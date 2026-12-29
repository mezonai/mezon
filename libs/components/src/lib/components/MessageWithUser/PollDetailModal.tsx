import { useEscapeKeyClose } from '@mezon/core';
import { MezonIcon, MzIcons24 } from '@mezon/ui';
import { createImgproxyUrl } from '@mezon/utils';
import type { ReactNode } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useEnsureVisibleClanMembers } from '../../hooks/useEnsureVisibleClanMembers';
import { AvatarImage } from '../AvatarImage/AvatarImage';
import { ProNameBadge, UserAvatarFrame } from '../ProfileBadges';
import type { PollVoter } from './PollMessage';
import { renderPollTextWithEmoji } from './PollMessage';

const POLL_DETAIL_OPTIONS_SCROLL_AFTER = 5;
const NO_VOTERS: PollVoter[] = [];

type PollVoterScrollAreaProps = {
	clanId: string;
	voters: PollVoter[];
	children: ReactNode;
};

const PollVoterScrollArea = ({ clanId, voters, children }: PollVoterScrollAreaProps) => {
	const voterIds = useMemo(() => voters.map((voter) => voter.userId), [voters]);
	const { listRef, onScroll } = useEnsureVisibleClanMembers(clanId, voterIds);

	return (
		<div ref={listRef} className="overflow-y-auto overflow-x-hidden p-3 pr-2 thread-scroll" onScroll={onScroll}>
			{children}
		</div>
	);
};

export type PollDetailModalProps = {
	open: boolean;
	clanId: string;
	onClose: () => void;
	question: string;
	answers: string[];
	voteCounts: number[];
	totalVotes: number;
	votersByOption?: PollVoter[][];
	initialSelectedIndex?: number;
	votedAnswers?: number[];
	loading?: boolean;
};

export const PollDetailModal = ({
	open,
	clanId,
	onClose,
	question,
	answers,
	voteCounts,
	totalVotes,
	votersByOption,
	initialSelectedIndex = 0,
	votedAnswers = [],
	loading = false
}: PollDetailModalProps): ReactNode => {
	const { t } = useTranslation('message');
	const [selectedIndex, setSelectedIndex] = useState(initialSelectedIndex);
	const modalRef = useRef<HTMLDivElement>(null);

	useEscapeKeyClose(modalRef, onClose, open);

	useEffect(() => {
		if (open) setSelectedIndex(initialSelectedIndex);
	}, [open, initialSelectedIndex]);

	useEffect(() => {
		if (!open) return;
		const prev = document.body.style.overflow;
		document.body.style.overflow = 'hidden';
		return () => {
			document.body.style.overflow = prev;
		};
	}, [open]);

	if (!open) return null;

	const detailVoters = votersByOption?.[selectedIndex] ?? NO_VOTERS;

	const modalContent = (
		<>
			<div className="fixed inset-0 z-50 bg-modal-overlay" onClick={onClose} />
			<div
				ref={modalRef}
				tabIndex={-1}
				className="fixed inset-0 z-50 flex items-center justify-center p-4 outline-none focus:outline-none"
				onClick={(e) => e.stopPropagation()}
			>
				<div className="bg-theme-primary rounded-lg w-full min-w-[600px] min-h-[700px] max-w-[620px] shadow-xl flex flex-col max-h-[85vh] overflow-hidden">
					<div className="border-b border-theme-primary p-4">
						<div className="flex items-start justify-between gap-3 flex-shrink-0">
							<h3 className="text-xl font-bold text-theme-primary-active break-all min-w-0 flex-1">{question}</h3>
							<button
								type="button"
								onClick={onClose}
								className="group/mzi p-2 rounded-md border border-transparent text-theme-primary text-theme-primary-hover hover:border-theme-primary bg-item-theme-hover transition-colors flex-shrink-0"
							>
								<MezonIcon
									icon={MzIcons24.mzClose}
									className="text-[var(--mz-icon)] group-hover/mzi:text-[var(--mz-icon-selected)]"
								/>
							</button>
						</div>

						<div className="pt-2 flex-shrink-0">
							<p className="text-xm text-theme-primary">
								{totalVotes} {totalVotes < 2 ? t('poll.vote') : t('poll.votes')}
							</p>
						</div>
					</div>

					<div className="flex flex-1 min-h-0 py-4 border-theme-primary">
						<div className="w-[35%] min-h-0 border-r-theme-primary flex flex-col overflow-hidden">
							<div
								className={
									answers.length > POLL_DETAIL_OPTIONS_SCROLL_AFTER
										? 'max-h-[280px] overflow-y-auto overflow-x-hidden px-4 pr-2 thread-scroll'
										: 'overflow-y-auto overflow-x-hidden px-4 pr-2 thread-scroll'
								}
							>
								{answers.map((answer, index) => {
									const count = voteCounts[index];
									const isSelected = selectedIndex === index;
									const isVoted = votedAnswers.includes(index);
									return (
										<button
											key={index}
											type="button"
											onClick={() => setSelectedIndex(index)}
											className={`w-full text-left bg-theme-primary flex mb-1 items-center gap-2 px-3 py-2.5 rounded transition-colors border ${
												isSelected
													? 'text-theme-primary-active [background:var(--bg-active-member-channel)] border-theme-primary transition-colors'
													: isVoted
														? 'text-theme-primary border-theme-primary bg-item-theme-hover text-theme-primary-hover'
														: 'text-theme-primary text-theme-primary-hover hover:border-theme-primary bg-item-theme-hover border-transparent transition-colors'
											}`}
										>
											<span className="text-lg font-medium truncate flex-1 min-w-0">{renderPollTextWithEmoji(answer)}</span>
											<span className="text-xs text-theme-muted flex-shrink-0">({count})</span>
										</button>
									);
								})}
							</div>
						</div>

						<div className="flex-1 flex flex-col overflow-hidden">
							<PollVoterScrollArea key={selectedIndex} clanId={clanId} voters={loading ? NO_VOTERS : detailVoters}>
								{loading ? (
									<p className="text-lg text-theme-primary">{t('poll.loadingVoterDetails', { defaultValue: 'Loading...' })}</p>
								) : detailVoters.length === 0 ? (
									<p className="text-lg text-theme-primary">{t('poll.noVoterDetails')}</p>
								) : (
									<ul className="space-y-2">
										{detailVoters.map((voter, i) => (
											<li key={i} className="flex items-center gap-3">
												<UserAvatarFrame userId={voter.userId}>
													<AvatarImage
														alt={voter.displayName}
														username={voter.username}
														className="w-10 h-10 flex-shrink-0 rounded-full object-cover"
														src={voter.avatar}
														srcImgProxy={
															voter.avatar
																? createImgproxyUrl(voter.avatar, {
																		width: 100,
																		height: 100,
																		resizeType: 'fill-down'
																	})
																: undefined
														}
													/>
												</UserAvatarFrame>
												<div className="min-w-0 flex-1">
													<div className="flex items-center min-w-0">
														<p className="text-sm font-medium text-theme-primary truncate">{voter.displayName}</p>
														<ProNameBadge userId={voter.userId} className="ml-1" />
													</div>
													<p className="text-xs text-theme-primary truncate">{voter.username}</p>
												</div>
											</li>
										))}
									</ul>
								)}
							</PollVoterScrollArea>
						</div>
					</div>
				</div>
			</div>
		</>
	);

	return createPortal(modalContent, document.body) as ReactNode;
};
