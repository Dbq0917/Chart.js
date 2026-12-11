import {
  _limitValue,
  _lookupByKey,
  clipArea,
  isNullOrUndef,
  listenArrayEvents,
  resolve,
  unclipArea,
  unlistenArrayEvents
} from '../helpers/index.js';

const decimationCaches = new WeakMap();
const MAX_INCREMENTAL_POINTS = 1000;

function isLocalExtremum(prevY, y, nextY) {
  return (y >= prevY && y > nextY) || (y > prevY && y >= nextY) ||
    (y <= prevY && y < nextY) || (y < prevY && y <= nextY);
}

function extremumProminence(prevY, y, nextY) {
  const high = Math.max(prevY, nextY);
  const low = Math.min(prevY, nextY);
  return y > high ? y - high : y < low ? low - y : 0;
}

function pushExtremum(heap, heapScores, index, score, limit) {
  if (limit <= 0) {
    return;
  }
  if (heap.length < limit) {
    heap.push(index);
    heapScores.push(score);
    let i = heap.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (heapScores[parent] <= heapScores[i]) {
        break;
      }
      [heapScores[parent], heapScores[i]] = [heapScores[i], heapScores[parent]];
      [heap[parent], heap[i]] = [heap[i], heap[parent]];
      i = parent;
    }
    return;
  }
  if (score <= heapScores[0]) {
    return;
  }

  heap[0] = index;
  heapScores[0] = score;
  let i = 0;
  for (;;) {
    const left = i * 2 + 1;
    const right = left + 1;
    let smallest = i;
    if (left < heap.length && heapScores[left] < heapScores[smallest]) {
      smallest = left;
    }
    if (right < heap.length && heapScores[right] < heapScores[smallest]) {
      smallest = right;
    }
    if (smallest === i) {
      break;
    }
    [heapScores[smallest], heapScores[i]] = [heapScores[i], heapScores[smallest]];
    [heap[smallest], heap[i]] = [heap[i], heap[smallest]];
    i = smallest;
  }
}

function lttbDecimation(data, start, count, availableWidth, options) {
  /**
   * Budget based on the Largest Triangle Three Buckets algorithm.
   *
   * The original LTTB only maximizes triangle area and drops narrow extrema.
   * This variant spends the same sample budget on prominent extrema (with their
   * neighbours, to keep spikes local) and fills the rest evenly so the area
   * under a smooth baseline stays close to the source.
   */
  const samples = options.samples || availableWidth;
  // There are less points than the threshold, returning the whole array
  if (samples >= count) {
    return data.slice(start, start + count);
  }

  const endIndex = start + count - 1;
  const selected = new Uint8Array(count);
  let selectedCount = 0;
  const mark = (index) => {
    const offset = index - start;
    if (!selected[offset]) {
      selected[offset] = 1;
      selectedCount++;
    }
  };

  mark(start);
  mark(endIndex);

  // A narrow spike costs one sample in the middle, but two more on either side
  // to keep its area local. Rank extrema by prominence so the loudest alarms win
  // when the sample budget cannot hold every wiggle.
  const tripleBudget = Math.max(0, Math.floor((samples - 2) / 3));
  const heap = [];
  const heapScores = [];
  for (let i = start + 1; i < endIndex; ++i) {
    const prevY = data[i - 1].y;
    const y = data[i].y;
    const nextY = data[i + 1].y;
    if (isLocalExtremum(prevY, y, nextY)) {
      pushExtremum(heap, heapScores, i, extremumProminence(prevY, y, nextY), tripleBudget);
    }
  }

  for (const index of heap) {
    const first = Math.max(start, index - 1);
    const last = Math.min(endIndex, index + 1);
    for (let i = first; i <= last; ++i) {
      if (selectedCount < samples) {
        mark(i);
      }
    }
  }

  // Fill the remaining budget evenly over the source range. Unlike the original
  // LTTB pass, this does not let one region consume the budget and leaves the
  // trapezoidal area of the baseline close to the source line.
  while (selectedCount < samples) {
    const remaining = samples - selectedCount;
    const step = count / remaining;
    let added = false;
    for (let j = 0; j < remaining; ++j) {
      let index = start + Math.min(count - 1, Math.floor((j + 0.5) * step));
      while (index <= endIndex && selected[index - start]) {
        index++;
      }
      if (index > endIndex) {
        index = start;
        while (index <= endIndex && selected[index - start]) {
          index++;
        }
      }
      if (index <= endIndex) {
        mark(index);
        added = true;
        if (selectedCount === samples) {
          break;
        }
      }
    }
    if (!added) {
      break;
    }
  }

  const decimated = [];
  for (let i = start; i <= endIndex; ++i) {
    if (selected[i - start]) {
      decimated.push(data[i]);
    }
  }
  return decimated;
}

function minMaxDecimation(data, start, count, availableWidth) {
  if (count <= 2) {
    return data.slice(start, start + count);
  }

  const end = start + count - 1;
  // A bit per input point keeps the selection ordered, duplicate-free and
  // bounded in memory. It also avoids creating replacement point objects:
  // keeping the original object means tooltips and scriptable options still
  // see the exact raw x/y values.
  const selected = new Uint8Array(count);
  const mark = (index) => {
    selected[index - start] = 1;
  };

  mark(start);
  mark(end);

  const width = Math.max(1, Math.floor(availableWidth || 1));

  // Each change of direction is an extremum of the source line. Keeping them
  // makes alarm spikes immune to the pixel bucket size and keeps the visible
  // outline anchored to actual samples. Rank by prominence and cap the extras
  // so pathological alternating data cannot defeat decimation entirely.
  const extremaHeap = [];
  const extremaScores = [];
  const extremaLimit = Math.max(512, width * 4);
  let dataMinY = data[start].y;
  let dataMaxY = data[start].y;
  for (let i = start + 1; i < end; ++i) {
    const prevY = data[i - 1].y;
    const y = data[i].y;
    const nextY = data[i + 1].y;
    dataMinY = Math.min(dataMinY, y);
    dataMaxY = Math.max(dataMaxY, y);
    if (isLocalExtremum(prevY, y, nextY)) {
      pushExtremum(extremaHeap, extremaScores, i, extremumProminence(prevY, y, nextY), extremaLimit);
    }
  }
  const neighborThreshold = (dataMaxY - dataMinY) * 0.02;
  for (let j = 0; j < extremaHeap.length; ++j) {
    const index = extremaHeap[j];
    mark(index);
    if (extremaScores[j] >= neighborThreshold) {
      mark(Math.max(start, index - 1));
      mark(Math.min(end, index + 1));
    }
  }

  const xMin = data[start].x;
  const xMax = data[end].x;
  const dx = xMax - xMin;
  const bucketSize = dx > 0 ? dx / width : count / width;
  const bucketFor = (index) => {
    const value = dx > 0
      ? (data[index].x - xMin) / bucketSize
      : (index - start) / bucketSize;
    return Math.min(width - 1, Math.max(0, Math.floor(value)));
  };

  // Preserve the shape inside a pixel column. The first and last sample keep
  // the column connected to its neighbours; min and max keep the vertical
  // extent. The old implementation dropped the final column and rewrote the x
  // coordinate of extrema to an average, which made their tooltip values drift.
  let bucket = bucketFor(start);
  let bucketStart = start;
  let minIndex = start;
  let maxIndex = start;
  let minY = data[start].y;
  let maxY = data[start].y;

  const flush = (lastIndex) => {
    mark(bucketStart);
    mark(lastIndex);
    mark(minIndex);
    mark(maxIndex);
    mark(bucketStart + ((lastIndex - bucketStart) >> 1));
  };

  for (let i = start + 1; i <= end; ++i) {
    const y = data[i].y;
    const nextBucket = bucketFor(i);
    if (nextBucket !== bucket) {
      flush(i - 1);
      bucket = nextBucket;
      bucketStart = minIndex = maxIndex = i;
      minY = maxY = y;
      continue;
    }

    if (y < minY) {
      minY = y;
      minIndex = i;
    }
    if (y > maxY) {
      maxY = y;
      maxIndex = i;
    }
  }
  flush(end);

  const decimated = [];
  for (let i = start; i <= end; ++i) {
    if (selected[i - start]) {
      decimated.push(data[i]);
    }
  }
  return decimated;
}

function cleanDecimatedDataset(dataset) {
  decimationCaches.delete(dataset);
  if (dataset._decimated && !Object.isSealed(dataset)) {
    const data = dataset._data;
    delete dataset._decimated;
    delete dataset._data;
    Object.defineProperty(dataset, 'data', {
      configurable: true,
      enumerable: true,
      writable: true,
      value: data,
    });
  }
}

function routeDataAppends(raw, decimated) {
  Object.defineProperty(decimated, 'push', {
    configurable: true,
    value: function() {
      for (let i = 0; i < arguments.length; ++i) {
        raw[raw.length] = arguments[i];
      }
      return raw.length;
    }
  });
}

function cleanDecimatedData(chart) {
  chart.data.datasets.forEach((dataset) => {
    cleanDecimatedDataset(dataset);
  });
}

function getStartAndCountOfVisiblePointsSimplified(meta, points) {
  const pointCount = points.length;

  let start = 0;
  let count;

  const {iScale} = meta;
  const {min, max, minDefined, maxDefined} = iScale.getUserBounds();

  if (minDefined) {
    start = _limitValue(_lookupByKey(points, iScale.axis, min).lo, 0, pointCount - 1);
  }
  if (maxDefined) {
    count = _limitValue(_lookupByKey(points, iScale.axis, max).hi + 1, start, pointCount) - start;
  } else {
    count = pointCount - start;
  }

  return {start, count};
}

function isCacheReusable(cache, data, start, availableWidth, algorithm, samples) {
  return cache
    && cache.data === data
    && cache.start === start
    && cache.availableWidth === availableWidth
    && cache.algorithm === algorithm
    && cache.samples === samples;
}

function appendToDecimated(cache, data, start, count, endIndex) {
  if (count <= cache.count || count - cache.count > MAX_INCREMENTAL_POINTS) {
    return false;
  }
  if (cache.decimated.length + count - cache.count > cache.pointLimit) {
    return false;
  }
  if (data[start] !== cache.first || data[start + cache.count - 1] !== cache.last) {
    return false;
  }

  // An append does not move existing points. Adding the new samples to the
  // existing output keeps the array identity stable, so the controller can sync
  // one element instead of rebuilding every decimated point.
  const decimated = cache.decimated;
  for (let i = cache.count; i < count; ++i) {
    decimated[decimated.length] = data[start + i];
  }
  cache.first = data[start];
  cache.count = count;
  cache.last = data[endIndex];
  cache.rawLength = data.length;
  return true;
}

function scaleHasFixedBounds(scale) {
  const {minDefined, maxDefined} = scale.getUserBounds();
  return minDefined && maxDefined;
}

function canFastAppend(meta, cache, data, start, count) {
  const line = meta.dataset;
  const lineOptions = line && line.options;
  if (!lineOptions || (lineOptions.fill === true && !lineOptions.backgroundColor)) {
    return false;
  }
  if (lineOptions.tension || lineOptions.stepped || lineOptions.cubicInterpolationMode === 'monotone') {
    return false;
  }
  if (lineOptions.fill !== false && lineOptions.fill !== true) {
    return false;
  }
  if (meta._stacked || meta._parsed !== cache.decimated) {
    return false;
  }
  if (cache.decimated.length !== meta.data.length) {
    return false;
  }
  const firstPointOptions = meta.data[0] && meta.data[0].options;
  if (firstPointOptions && firstPointOptions.radius > 0) {
    return false;
  }
  if (!scaleHasFixedBounds(meta.iScale) || !scaleHasFixedBounds(meta.vScale)) {
    return false;
  }
  if (data[start] !== cache.first || data[start + cache.count - 1] !== cache.last) {
    return false;
  }
  if (cache.decimated.length + count - cache.count > cache.pointLimit) {
    return false;
  }
  return count > cache.count && count - cache.count <= MAX_INCREMENTAL_POINTS;
}

function collectFastAppends(chart, options) {
  if (!options.enabled || !chart.chartArea || chart.options.animation !== false) {
    return;
  }

  const updates = [];
  for (let index = 0; index < chart.data.datasets.length; ++index) {
    const dataset = chart.data.datasets[index];
    const cache = decimationCaches.get(dataset);
    if (!cache || !dataset._data || dataset._data.length === cache.rawLength) {
      continue;
    }
    if (cache.algorithm !== 'min-max') {
      return;
    }

    const data = dataset._data;
    const meta = chart.getDatasetMeta(index);
    if (chart.width !== cache.chartWidth || chart.height !== cache.chartHeight) {
      return;
    }
    const {start, count} = getStartAndCountOfVisiblePointsSimplified(meta, data);
    if (!canFastAppend(meta, cache, data, start, count)) {
      return;
    }
    updates.push({cache, data, meta, start, count});
  }
  return updates.length ? updates : undefined;
}

function drawAppendedPoints(ctx, update) {
  const {cache, meta, count} = update;
  const line = meta.dataset;
  const options = line.options;
  const iScale = meta.iScale;
  const vScale = meta.vScale;
  const iAxis = iScale.axis;
  const vAxis = vScale.axis;
  const elements = meta.data;
  const decimated = cache.decimated;
  const first = cache.count;
  const last = count - 1;
  const basePixel = vScale.getBasePixel();
  const controller = meta.controller;

  // The controller listens to its data array to insert elements. This path
  // updates the one appended element itself, so temporarily detach the listener
  // instead of paying for a resync of the whole decimated dataset.
  unlistenArrayEvents(decimated, controller);
  try {
    for (let i = first; i <= last; ++i) {
      decimated[decimated.length] = update.data[update.start + i];
    }
  } finally {
    listenArrayEvents(decimated, controller);
  }

  let previous = elements[elements.length - 1];
  for (let i = first; i <= last; ++i) {
    const dataIndex = elements.length;
    const parsed = decimated[dataIndex];
    const element = new controller.dataElementType();
    element.options = previous.options;
    controller.updateElement(element, dataIndex, {
      x: iScale.getPixelForValue(parsed[iAxis], dataIndex),
      y: vScale.getPixelForValue(parsed[vAxis], dataIndex),
      skip: false
    }, 'none');
    elements.push(element);

    const x0 = previous.x;
    const y0 = previous.y;
    const x1 = element.x;
    const y1 = element.y;
    if (options.fill === true && options.backgroundColor && !previous.skip) {
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.lineTo(x1, basePixel);
      ctx.lineTo(x0, basePixel);
      ctx.closePath();
      ctx.fillStyle = options.backgroundColor;
      ctx.fill();
    }
    if (options.borderWidth && options.showLine !== false && !previous.skip) {
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    }
    previous = element;
  }

  delete line._segments;
  delete line._path;
}

function drawFastAppends(chart, updates) {
  const ctx = chart.ctx;
  ctx.save();
  clipArea(ctx, chart.chartArea);
  for (const update of updates) {
    const line = update.meta.dataset;
    const options = line.options;
    const borderDash = options.borderDash;
    ctx.save();
    ctx.lineCap = options.borderCapStyle;
    ctx.lineJoin = options.borderJoinStyle;
    ctx.lineWidth = options.borderWidth;
    ctx.strokeStyle = options.borderColor;
    ctx.setLineDash(borderDash || []);
    ctx.lineDashOffset = options.borderDashOffset || 0;
    drawAppendedPoints(ctx, update);
    ctx.restore();
  }
  unclipArea(ctx);
  ctx.restore();
}

function tryFastAppend(chart, options) {
  const updates = collectFastAppends(chart, options);
  if (!updates) {
    return false;
  }

  drawFastAppends(chart, updates);
  for (const {cache, data, start, count} of updates) {
    cache.count = count;
    cache.last = data[start + count - 1];
    cache.rawLength = data.length;
  }
  return true;
}

export default {
  id: 'decimation',

  defaults: {
    algorithm: 'min-max',
    enabled: false,
  },

  beforeUpdate: (chart, args, options) => {
    if (tryFastAppend(chart, options)) {
      return false;
    }
  },

  beforeElementsUpdate: (chart, args, options) => {
    if (!options.enabled) {
      // The decimation plugin may have been previously enabled. Need to remove old `dataset._data` handlers
      cleanDecimatedData(chart);
      return;
    }

    // Assume the entire chart is available to show a few more points than needed
    const availableWidth = chart.width;

    chart.data.datasets.forEach((dataset, datasetIndex) => {
      const {_data, indexAxis} = dataset;
      const meta = chart.getDatasetMeta(datasetIndex);
      const data = _data || dataset.data;

      if (!Object.isExtensible(dataset)) {
        return;
      }

      if (resolve([indexAxis, chart.options.indexAxis]) === 'y') {
        // Decimation is only supported for lines that have an X indexAxis
        return;
      }

      if (!meta.controller.supportsDecimation) {
        // Only line datasets are supported
        return;
      }

      const xAxis = chart.scales[meta.xAxisID];
      if (xAxis.type !== 'linear' && xAxis.type !== 'time') {
        // Only linear interpolation is supported
        return;
      }

      if (chart.options.parsing) {
        // Plugin only supports data that does not need parsing
        return;
      }

      let {start, count} = getStartAndCountOfVisiblePointsSimplified(meta, data);
      const threshold = options.threshold || 4 * availableWidth;
      if (count <= threshold) {
        // No decimation is required until we are above this threshold
        cleanDecimatedDataset(dataset);
        return;
      }

      if (isNullOrUndef(_data)) {
        // First time we are seeing this dataset
        // We override the 'data' property with a setter that stores the
        // raw data in _data, but reads the decimated data from _decimated
        dataset._data = data;
        delete dataset.data;
        Object.defineProperty(dataset, 'data', {
          configurable: true,
          enumerable: true,
          get: function() {
            return this._decimated;
          },
          set: function(d) {
            this._data = d;
          }
        });
      }

      // Point the chart to the decimated data
      const algorithm = options.algorithm;
      const samples = algorithm === 'lttb' ? options.samples || availableWidth : 0;
      const endIndex = start + count - 1;
      const cache = decimationCaches.get(dataset);
      if (isCacheReusable(cache, data, start, availableWidth, algorithm, samples)) {
        if (count === cache.count && data[start] === cache.first && data[endIndex] === cache.last) {
          dataset._decimated = cache.decimated;
          return;
        }
        if (algorithm !== 'lttb' && appendToDecimated(cache, data, start, count, endIndex)) {
          dataset._decimated = cache.decimated;
          return;
        }
      }

      let decimated;
      switch (algorithm) {
      case 'lttb':
        decimated = lttbDecimation(data, start, count, availableWidth, options);
        break;
      case 'min-max':
        decimated = minMaxDecimation(data, start, count, availableWidth);
        break;
      default:
        throw new Error(`Unsupported decimation algorithm '${options.algorithm}'`);
      }

      dataset._decimated = decimated;
      routeDataAppends(data, decimated);
      decimationCaches.set(dataset, {
        data,
        start,
        count,
        availableWidth,
        algorithm,
        samples,
        decimated,
        first: data[start],
        last: data[endIndex],
        rawLength: data.length,
        chartWidth: chart.width,
        chartHeight: chart.height,
        pointLimit: Math.max(availableWidth * 2, decimated.length * 1.5)
      });
    });
  },

  stop(chart) {
    cleanDecimatedData(chart);
  }
};
