# Data Decimation

The decimation plugin can be used with line charts to automatically decimate data at the start of the chart lifecycle. Before enabling this plugin, review the [requirements](#requirements) to ensure that it will work with the chart you want to create.

## Configuration Options

Namespace: `options.plugins.decimation`, the global options for the plugin are defined in `Chart.defaults.plugins.decimation`.

| Name | Type | Default | Description
| ---- | ---- | ------- | -----------
| `enabled` | `boolean` | `false` | Is decimation enabled?
| `algorithm` | `string` | `'min-max'` | Decimation algorithm to use. See the [more...](#decimation-algorithms)
| `samples` | `number` | | If the `'lttb'` algorithm is used, this is the exact number of samples in the output dataset. Defaults to the canvas width to pick 1 sample per pixel.
| `threshold` | `number` | | If the number of samples in the current axis range is above this value, the decimation will be triggered. Defaults to 4 times the canvas width.<br />The number of point after decimation can be higher than the `threshold` value.

## Decimation Algorithms

Decimation algorithm to use for data. Options are:

* `'lttb'`
* `'min-max'`

### Largest Triangle Three Bucket (LTTB) Decimation

The LTTB budget is used to keep the trend visible with a small number of samples. Prominent local extrema are selected first, together with their neighbouring samples so narrow spikes keep their value and area. The remaining budget is spread evenly over the range to preserve the trapezoidal area and the shape of the baseline.

### Min/Max Decimation

[Min/max](https://digital.ni.com/public.nsf/allkb/F694FFEEA0ACF282862576020075F784) decimation keeps the first, last, minimum, maximum and midpoint of each pixel column. Local extrema are ranked by prominence and kept in addition, so alarm peaks are not lost when they share a pixel column. This type of decimation works well for a noisy signal where both peaks and the area below the line matter.

Both algorithms keep references to the original data points. Tooltip and scriptable-option contexts therefore read the exact raw `x` and `y` values of a selected sample. Selection is deterministic for the same data, options and chart size.

While decimation is active, `dataset.data.push(...)` is routed to the original data array so live updates do not get lost. When animations are disabled and both axes have fixed `min`/`max` bounds, appending points to a `'min-max'` dataset takes an incremental path: only the new elements and line segments are updated and drawn. The next regular update falls back to the full render path.

## Requirements

To use the decimation plugin, the following requirements must be met:

1. The dataset must have an [`indexAxis`](../charts/line.md#general) of `'x'`
2. The dataset must be a line
3. The X axis for the dataset must be either a [`'linear'`](../axes/cartesian/linear.md) or [`'time'`](../axes/cartesian/time.md) type axis
4. Data must not need parsing, i.e. [`parsing`](../general/data-structures.md#dataset-configuration) must be `false`
5. The dataset object must be mutable. The plugin stores the original data as `dataset._data` and then defines a new `data` property on the dataset. A dataset object that is not extensible (frozen, sealed or `Object.preventExtensions`) is left undecimated.
6. There must be more points on the chart than the threshold value. Take a look at the Configuration Options for more information.

## Related Samples

* [Data Decimation Sample](../samples/advanced/data-decimation)
