type SelectGroupProps = {
	groupName?: string;
	children?: React.ReactNode;
	isSearch?: boolean;
};

const SelectGroup = ({ groupName, children }: SelectGroupProps) => {
	return (
		<div className="p-2 border-b border-theme-primary last:border-b-0">
			{groupName && (
				<div className="flex items-center px-2 pt-1 pb-1.5">
					<h3 className="text-[11px] font-semibold uppercase tracking-wider text-theme-muted">{groupName}</h3>
				</div>
			)}
			<div className="flex flex-col gap-0.5">{children}</div>
		</div>
	);
};

export default SelectGroup;
