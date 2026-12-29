import { selectMemberClanByUserId, useAppSelector } from '@mezon/store';

type Props = {
	readonly id: string;
	url?: string;
	name?: string;
};

function StoreNameComponent({ id }: { readonly id: string }) {
	const user = useAppSelector((state) => selectMemberClanByUserId(state, id));
	return (
		<p title={user?.user?.username} className="text-sm font-medium text-theme-primary truncate max-w-[150px] inline-no-wrap">
			{user?.user?.username}
		</p>
	);
}

export function NameComponent({ id, name }: Props) {
	if (name?.trim()) {
		return (
			<p title={name} className="text-sm font-medium text-theme-primary truncate max-w-[150px] inline-no-wrap">
				{name}
			</p>
		);
	}
	return <StoreNameComponent id={id} />;
}
