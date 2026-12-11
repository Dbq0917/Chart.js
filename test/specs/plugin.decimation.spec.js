describe('Plugin.decimation', function() {

  describe('lttb', function() {
    const originalData = [
      {x: 0, y: 0},
      {x: 1, y: 1},
      {x: 2, y: 2},
      {x: 3, y: 3},
      {x: 4, y: 4},
      {x: 5, y: 5},
      {x: 6, y: 6},
      {x: 7, y: 7},
      {x: 8, y: 8},
      {x: 9, y: 9}];

    it('should draw all element if sample is greater than data based on canvas width', function() {
      var chart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            data: originalData,
            label: 'dataset1'
          }]
        },
        scales: {
          x: {
            type: 'linear',
            min: 0,
            max: 9
          }
        },
        options: {
          plugins: {
            decimation: {
              enabled: true,
              algorithm: 'lttb',
              samples: 100
            }
          }
        }
      }, {
        canvas: {
          height: 1,
          width: 1
        },
        wrapper: {
          height: 1,
          width: 1
        }
      });

      expect(chart.data.datasets[0].data.length).toBe(10);
    });

    it('should draw the specified number of elements based on canvas width', function() {
      var chart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            data: originalData,
            label: 'dataset1'
          }]
        },
        options: {
          parsing: false,
          scales: {
            x: {
              type: 'linear',
              min: 0,
              max: 9
            }
          },
          plugins: {
            decimation: {
              enabled: true,
              algorithm: 'lttb',
              samples: 7
            }
          }
        }
      }, {
        canvas: {
          height: 1,
          width: 1
        },
        wrapper: {
          height: 1,
          width: 1
        }
      });

      expect(chart.data.datasets[0].data.length).toBe(7);
    });

    it('should draw the specified number of elements based on threshold', function() {
      var chart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            data: originalData,
            label: 'dataset1'
          }]
        },
        options: {
          parsing: false,
          scales: {
            x: {
              type: 'linear'
            }
          },
          plugins: {
            decimation: {
              enabled: true,
              algorithm: 'lttb',
              samples: 5,
              threshold: 7
            }
          }
        }
      }, {
        canvas: {
          height: 100,
          width: 100
        },
        wrapper: {
          height: 100,
          width: 100
        }
      });

      expect(chart.data.datasets[0].data.length).toBe(5);
    });

    it('should draw all element only in range', function() {
      var chart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            data: originalData,
            label: 'dataset1'
          }]
        },
        options: {
          parsing: false,
          scales: {
            x: {
              type: 'linear',
              min: 3,
              max: 6
            }
          },
          plugins: {
            decimation: {
              enabled: true,
              algorithm: 'lttb',
              samples: 7
            }
          }
        }
      }, {
        canvas: {
          height: 1,
          width: 1
        },
        wrapper: {
          height: 1,
          width: 1
        }
      });

      // Data range is 4 (3->6) and the first point is added
      const expectedPoints = 5;
      expect(chart.data.datasets[0].data.length).toBe(expectedPoints);
      expect(chart.data.datasets[0].data[0].x).toBe(originalData[2].x);
      expect(chart.data.datasets[0].data[1].x).toBe(originalData[3].x);
      expect(chart.data.datasets[0].data[2].x).toBe(originalData[4].x);
      expect(chart.data.datasets[0].data[3].x).toBe(originalData[5].x);
      expect(chart.data.datasets[0].data[4].x).toBe(originalData[6].x);
    });

    it('should not crash with uneven points', function() {
      const data = [];
      for (let i = 0; i < 15552; i++) {
        data.push({x: i, y: i});
      }

      function createChart() {
        return window.acquireChart({
          type: 'line',
          data: {
            datasets: [{
              data
            }]
          },
          options: {
            devicePixelRatio: 1.25,
            parsing: false,
            scales: {
              x: {
                type: 'linear'
              }
            },
            plugins: {
              decimation: {
                enabled: true,
                algorithm: 'lttb'
              }
            }
          }
        }, {
          canvas: {width: 511, height: 511},
        });
      }
      expect(createChart).not.toThrow();
    });

    function decimatedConfig(dataset) {
      return {
        type: 'line',
        data: {
          datasets: [dataset]
        },
        options: {
          parsing: false,
          scales: {
            x: {
              type: 'linear'
            }
          },
          plugins: {
            decimation: {
              enabled: true,
              algorithm: 'lttb',
              samples: 5,
              threshold: 7
            }
          }
        }
      };
    }

    it('should leave a frozen dataset undecimated', function() {
      const dataset = Object.freeze({data: originalData, label: 'dataset1'});
      let chart;

      expect(function() {
        chart = window.acquireChart(decimatedConfig(dataset));
      }).not.toThrow();
      expect(chart.getDatasetMeta(0).data.length).toBe(10);
    });

    it('should leave a sealed dataset undecimated', function() {
      const dataset = Object.seal({data: originalData, label: 'dataset1'});
      let chart;

      expect(function() {
        chart = window.acquireChart(decimatedConfig(dataset));
      }).not.toThrow();
      expect(chart.getDatasetMeta(0).data.length).toBe(10);
    });

    it('should not throw on destroy for a dataset frozen after decimation', function() {
      const dataset = {data: originalData, label: 'dataset1'};
      const chart = window.acquireChart(decimatedConfig(dataset));

      expect(dataset.data.length).toBe(5);
      Object.freeze(dataset);

      expect(function() {
        chart.destroy();
      }).not.toThrow();
    });

    it('should restore the original data when the chart is destroyed', function() {
      const dataset = {data: originalData, label: 'dataset1'};
      const chart = window.acquireChart(decimatedConfig(dataset));

      expect(dataset.data.length).toBe(5);

      chart.destroy();

      expect(dataset.data).toBe(originalData);
      expect(dataset._data).toBeUndefined();
      expect(dataset._decimated).toBeUndefined();
    });

    it('should restore the original data when decimation is turned off', function() {
      const dataset = {data: originalData, label: 'dataset1'};
      const chart = window.acquireChart(decimatedConfig(dataset));

      expect(dataset.data.length).toBe(5);

      chart.options.plugins.decimation = false;
      chart.update();

      expect(dataset.data).toBe(originalData);
      expect(dataset._data).toBeUndefined();
      expect(dataset._decimated).toBeUndefined();
    });
  });

  describe('integrity', function() {
    function makeData(count, spikeCount) {
      const data = [];
      const spikes = [];
      const interval = Math.floor(count / spikeCount);
      for (let i = 0; i < count; i++) {
        let y = 64 + Math.sin(i / 97) * 8 + Math.sin(i / 13) * 0.7;
        if (i > interval && i % interval === 0 && spikes.length < spikeCount) {
          y = 176;
          spikes.push(i);
        }
        data.push({x: i, y});
      }
      return {data, spikes};
    }

    function area(points) {
      let value = 0;
      for (let i = 1; i < points.length; i++) {
        const previous = points[i - 1];
        const point = points[i];
        value += (point.x - previous.x) * (previous.y + point.y) / 2;
      }
      return value;
    }

    function createChart(data, decimation) {
      return window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            data,
            pointRadius: 0,
            fill: true
          }]
        },
        options: {
          animation: false,
          parsing: false,
          normalized: true,
          scales: {
            x: {type: 'linear', min: 0, max: 6000, display: false},
            y: {type: 'linear', min: -200, max: 200, display: false}
          },
          plugins: {
            legend: {display: false},
            tooltip: {enabled: false},
            decimation: {
              enabled: true,
              threshold: 1,
              ...decimation
            }
          }
        }
      }, {
        canvas: {width: 500, height: 300}
      });
    }

    it('keeps min/max spikes and area within 5%', function() {
      const {data, spikes} = makeData(5000, 20);
      const rawArea = area(data);
      const chart = createChart(data, {algorithm: 'min-max'});
      const sampled = chart.data.datasets[0].data;

      expect(sampled.length).toBeLessThan(data.length);
      expect(spikes.every((index) => sampled.includes(data[index]))).toBe(true);
      expect(sampled[0]).toBe(data[0]);
      expect(sampled[sampled.length - 1]).toBe(data[data.length - 1]);
      expect(Math.abs(area(sampled) - rawArea) / Math.abs(rawArea)).toBeLessThan(0.05);

      chart.destroy();
    });

    it('keeps lttb spikes, exact sample count and area', function() {
      const {data, spikes} = makeData(5000, 20);
      const rawArea = area(data);
      const chart = createChart(data, {algorithm: 'lttb', samples: 400});
      const sampled = chart.data.datasets[0].data;

      expect(sampled).toHaveLength(400);
      expect(spikes.every((index) => sampled.includes(data[index]))).toBe(true);
      expect(Math.abs(area(sampled) - rawArea) / Math.abs(rawArea)).toBeLessThan(0.05);

      chart.destroy();
    });

    it('reads an exact spike value at the pointer', function() {
      const {data, spikes} = makeData(5000, 20);
      const chart = createChart(data, {algorithm: 'min-max'});
      const meta = chart.getDatasetMeta(0);
      const index = meta.data.findIndex((_element, i) => chart.getDatasetMeta(0).controller.getParsed(i) === data[spikes[0]]);

      expect(index).toBeGreaterThan(-1);
      const element = meta.data[index];
      const found = chart.getElementsAtEventForMode({
        type: 'mousemove',
        x: element.x,
        y: element.y,
        native: true
      }, 'nearest', {intersect: false}, false);

      expect(found).toHaveLength(1);
      expect(meta.controller.getParsed(found[0].index).y).toBe(176);

      chart.destroy();
    });

    it('is deterministic for two runs over the same data', function() {
      const run = () => {
        const {data} = makeData(5000, 20);
        const chart = createChart(data, {algorithm: 'min-max'});
        const sampled = chart.data.datasets[0].data.map(({x, y}) => `${x}:${y}`);
        chart.destroy();
        return sampled;
      };

      expect(run()).toEqual(run());
    });

    it('updates the output after appending points', function() {
      const {data} = makeData(5000, 20);
      const chart = createChart(data, {algorithm: 'min-max'});
      const first = {x: 5000, y: 72};
      const second = {x: 5001, y: 73};

      data.push(first);
      chart.update();
      data.push(second);
      chart.update();

      const meta = chart.getDatasetMeta(0);
      const sampled = chart.data.datasets[0].data;
      const lastIndex = meta.data.length - 1;
      const element = meta.data[lastIndex];

      expect(sampled[sampled.length - 1]).toBe(second);
      expect(meta.controller.getParsed(lastIndex)).toBe(second);
      expect(meta.data.length).toBe(sampled.length);

      const found = chart.getElementsAtEventForMode({
        type: 'mousemove',
        x: element.x,
        y: element.y,
        native: true
      }, 'nearest', {intersect: false}, false);
      expect(found).toHaveLength(1);
      expect(meta.controller.getParsed(found[0].index).y).toBe(73);

      const length = meta.data.length;
      chart.update();
      expect(meta.data.length).toBe(length);

      chart.destroy();
    });

    it('routes public data pushes to the raw data', function() {
      const {data} = makeData(5000, 20);
      const chart = createChart(data, {algorithm: 'min-max'});
      const point = {x: 5000, y: 74};

      chart.data.datasets[0].data.push(point);
      expect(chart.data.datasets[0]._data).toHaveLength(5001);
      expect(chart.data.datasets[0]._data[5000]).toBe(point);

      chart.update();
      expect(chart.data.datasets[0].data[chart.data.datasets[0].data.length - 1]).toBe(point);
      expect(chart.getDatasetMeta(0).controller.getParsed(chart.getDatasetMeta(0).data.length - 1)).toBe(point);

      chart.destroy();
    });
  });
});
