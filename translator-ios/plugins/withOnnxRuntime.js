// Points the onnxruntime-c pod at our own podspec; the reason is in onnxruntime-c.podspec.
const { withPodfile } = require('expo/config-plugins');

const LINE = "  pod 'onnxruntime-c', :podspec => '../plugins/onnxruntime-c/onnxruntime-c.podspec'\n";

module.exports = (config) =>
  withPodfile(config, (c) => {
    const file = c.modResults;
    if (!file.contents.includes(LINE)) {
      const anchor = '  use_expo_modules!\n';
      if (!file.contents.includes(anchor)) throw new Error('withOnnxRuntime: use_expo_modules! not found in the Podfile');
      file.contents = file.contents.replace(anchor, anchor + LINE);
    }
    return c;
  });
