// Android only: the iPhone app reads codes with the camera's own object output.
module.exports = {
  dependency: {
    platforms: {
      ios: null,
      android: {},
    },
  },
};
