export default {
	displayName: 'core',
	rootDir: '../..',
	roots: ['<rootDir>/libs/core/src'],
	coverageDirectory: '<rootDir>/coverage/libs/core',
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
		'^@mezon/utils$': '<rootDir>/libs/utils/src/index.ts'
	}
};
