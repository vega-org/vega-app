const {getDefaultConfig} = require('expo/metro-config');
const {withNativeWind} = require('nativewind/metro');

const config = getDefaultConfig(__dirname);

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
