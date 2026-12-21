import React from 'react';
import { MezonIcon } from '../mezon-icons';
import * as MzIcons20 from '../mezon-icons/20';
import { paginationItems } from './paginationItems';

type PaginationProps = {
	totalPages: number;
	currentPage: number;
	onPageChange: (page: number) => void;
};

const Pagination: React.FC<PaginationProps> = ({ totalPages, currentPage, onPageChange }) => {
	if (totalPages <= 1) return null;

	const pages = paginationItems(currentPage, totalPages);

	// Fixed-width slots: with a constant slot count, paging only relabels them.
	const baseBtn = 'py-1 rounded-md border text-sm transition-colors duration-200 w-10';
	const activeBtn = 'btn-primary btn-primary-hover text-white border-transparent';
	const normalBtn = 'bg-button-secondary bg-secondary-button-hover text-theme-primary border-theme-primary';
	const disabledBtn = 'opacity-50 cursor-not-allowed';

	return (
		<div className="flex gap-2 items-center justify-center py-1 min-w-0">
			<button
				className={`${baseBtn} ${normalBtn} ${currentPage === 1 ? disabledBtn : ''} items-center flex justify-center`}
				disabled={currentPage === 1}
				onClick={() => onPageChange(currentPage - 1)}
			>
				<MezonIcon icon={MzIcons20.mzChevronRight} className="rotate-180" />
			</button>

			{pages.map((p, idx) =>
				p !== null ? (
					<button key={idx} className={`${baseBtn} ${p === currentPage ? activeBtn : normalBtn}`} onClick={() => onPageChange(p)}>
						{p}
					</button>
				) : (
					<span key={idx} className="w-10 text-gray-500 flex items-center justify-center">
						...
					</span>
				)
			)}

			<button
				className={`${baseBtn} ${normalBtn} ${currentPage === totalPages ? disabledBtn : ''} items-center flex justify-center`}
				disabled={currentPage === totalPages}
				onClick={() => onPageChange(currentPage + 1)}
			>
				<MezonIcon icon={MzIcons20.mzChevronRight} />
			</button>
		</div>
	);
};

export default Pagination;
