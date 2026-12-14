type HeaderEventCreateProps = {
	tabs: string[];
	currentModal: number;
	onHandleTab: (num: number) => void;
};

const HeaderEventCreate = (props: HeaderEventCreateProps) => {
	const { tabs, currentModal, onHandleTab } = props;

	return tabs.map((item, index) => (
		<div className="flex-grow text-[10px] cursor-pointer" key={index} onClick={() => onHandleTab(index)}>
			<div
				className={`w-full h-[6px] rounded mb-2 cursor-pointer ${currentModal === index ? 'bg-[var(--mz-accent)]' : 'bg-[var(--border-primary)]'}`}
			/>
			<p className={currentModal === index ? 'text-theme-primary-active font-semibold' : 'text-theme-primary'}>{item}</p>
		</div>
	));
};

export default HeaderEventCreate;
