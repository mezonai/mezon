type TextFieldProps = {
	label: string;
	value: string;
	onChange: (value: string) => void;
	placeholder?: string;
};

const TextField = ({ label, value, onChange, placeholder }: TextFieldProps) => {
	return (
		<label className="block text-sm font-medium">
			{label}
			<input
				type="text"
				value={value}
				onChange={(event) => onChange(event.target.value)}
				placeholder={placeholder}
				className="mt-1.5 block h-10 w-full rounded-md border border-borderLightTabs bg-white px-3 font-normal placeholder:text-gray-500 outline-primary dark:border-white/10 dark:bg-bgModifierHover dark:placeholder:text-textSecondary dark:focus:border-borderDividerLight dark:focus:outline-none"
			/>
		</label>
	);
};

export default TextField;
