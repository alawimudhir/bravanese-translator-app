const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// The dictionary, its search code and the colours are shared with the web app one folder up.
config.watchFolders = [path.resolve(__dirname, '../src')];
config.resolver.nodeModulesPaths = [path.resolve(__dirname, 'node_modules')];

// The translation models are bundled as plain files.
config.resolver.assetExts.push('onnx');

module.exports = config;
