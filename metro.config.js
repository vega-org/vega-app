const path = require('path');
const {getDefaultConfig} = require('expo/metro-config');
const {withNativeWind} = require('nativewind/metro');

const config = getDefaultConfig(__dirname);

const escapeRegExp = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const backendPattern = new RegExp(
  `^${escapeRegExp(path.resolve(__dirname, 'backend'))}[/\\\\].*`,
);
const existingBlockList = config.resolver?.blockList;
config.resolver = {
  ...config.resolver,
  blockList: Array.isArray(existingBlockList)
    ? [...existingBlockList, backendPattern]
    : existingBlockList
      ? [existingBlockList, backendPattern]
      : [backendPattern],
};

const baseGetTransformOptions = config.transformer.getTransformOptions;
config.transformer.getTransformOptions = async (
  entryPoints,
  options,
  getDependenciesOf,
) => {
  const base = baseGetTransformOptions
    ? await baseGetTransformOptions(entryPoints, options, getDependenciesOf)
    : {};
  return {
    ...base,
    transform: {
      ...base?.transform,
      inlineRequires: true,
    },
  };
};

module.exports = withNativeWind(config, {input: './src/global.css'});
