export default {
	displayName: 'themes',
	rootDir: '../..',
	roots: ['<rootDir>/libs/themes/src'],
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
	moduleFileExtensions: ['ts', 'tsx', 'js', 'jsx']
};
