import { threadsActions, useAppDispatch } from '@mezon/store';

export type NavLinkProps = {
	readonly active?: boolean;
	readonly hasFrame?: boolean;
	readonly children?: React.ReactElement | string;
};

function NavLinkComponent({ active, hasFrame = false, children }: NavLinkProps) {
	const dispatch = useAppDispatch();
	const setTurnOffThreadMessage = () => {
		dispatch(threadsActions.setOpenThreadMessageState(false));
		dispatch(threadsActions.setValueThread(null));
	};
	const showOrbitRing = Boolean(active && !hasFrame);
	return (
		<div className={`group block relative rounded-3xl ${showOrbitRing ? 'mz-orbit-active-ring' : ''}`}>
			{(!active || hasFrame) && (
				<div className="flex absolute -left-2 items-center h-full">
					<div
						className={`${
							active
								? 'scale-y-100 h-7 bg-[var(--mz-orbit-on-rail,var(--mz-orbit,#f355ff))]'
								: 'h-5 scale-y-0 opacity-0 group-hover:scale-y-100 group-hover:opacity-100 bg-[var(--mz-rail-ink,var(--text-theme-primary))]'
						} rounded-xl w-1 transition-all duration-200 ease-out transform origin-center`}
					></div>
				</div>
			)}

			<div
				onClick={setTurnOffThreadMessage}
				className={`flex items-center justify-center overflow-hidden transition-all duration-200 ${showOrbitRing ? 'rounded-full' : ''}`}
			>
				{children}
			</div>
		</div>
	);
}

export default NavLinkComponent;
