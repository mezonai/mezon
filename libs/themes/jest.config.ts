/* eslint-disable */
export default {
  displayName: 'themes',
  preset: '../../jest.preset.js',
  passWithNoTests: true,
  transform: {
    '^.+\\.[tj]sx?$': ['babel-jest', { presets: ['@nx/react/babel'] }],
  },
  moduleFileExtensions: ['ts', 'tsx', 'js', 'jsx'],
  coverageDirectory: '../../coverage/libs/themes',
};
