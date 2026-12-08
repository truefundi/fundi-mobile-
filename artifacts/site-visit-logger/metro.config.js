const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// Prevent Metro from watching huge native build output directories (avoids ENOSPC on Linux).
const existingBlockList = Array.isArray(config.resolver.blockList)
  ? config.resolver.blockList
  : config.resolver.blockList
    ? [config.resolver.blockList]
    : [];

config.resolver.blockList = [
  ...existingBlockList,
  /\/android\/build\/.*/,
  /\/android\/app\/build\/.*/,
  /\/android\/\.gradle\/.*/,
  /\/android\/\.cxx\/.*/,
  /\/ios\/build\/.*/,
];

module.exports = config;
