export default {
	displayName: 'store',
	rootDir: '../..',
	roots: ['<rootDir>/libs/store/src'],
	coverageDirectory: '<rootDir>/coverage/libs/store',
	testEnvironment: 'node',
	transform: {
		'^.+\\.[tj]sx?$': [
			'babel-jest',
			{
				babelrc: false,
				configFile: false,
				presets: [
					['@babel/preset-env', { targets: { node: 'current' } }],
					'@babel/preset-typescript',
					['@babel/preset-react', { runtime: 'automatic' }]
				]
			}
		]
	},
	moduleNameMapper: {
		'^mezon-js-protobuf$': '<rootDir>/node_modules/mezon-js-protobuf/dist/mezon-js-protobuf.cjs.js',
		'^@mezon/transport$': '<rootDir>/libs/transport/src/index.ts',
		'^@mezon/utils$': '<rootDir>/libs/utils/src/index.ts',
		'^@mezon/logger$': '<rootDir>/libs/logger/src/index.ts'
	}
};
