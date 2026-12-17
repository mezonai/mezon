import {
	categoriesActions,
	createChannelApp,
	fetchClans,
	getApplicationDetail,
	selectAllAccount,
	selectAllCategories,
	selectAllClans,
	selectAppDetail,
	useAppDispatch,
	useAppSelector
} from '@mezon/store';
import type { ApiCreateChannelDescRequest } from 'mezon-js';
import { ChannelType } from 'mezon-js';
import { memo, useCallback, useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import { toast } from 'react-toastify';
import ModalAsk from './components/ModalAsk';
import ModalSuccess from './components/ModalSuccess';
import type { SelectFieldConfig } from './components/SelectField';
import SelectField from './components/SelectField';
import TextField from './components/TextField';

type ModalAddAppProps = {
	applicationId: string;
	handleOpenModal: () => void;
};

const ModalAddApp = memo(({ applicationId, handleOpenModal }: ModalAddAppProps) => {
	const dispatch = useAppDispatch();
	const account = useSelector(selectAllAccount);
	const appDetail = useAppSelector(selectAppDetail);
	const [openSuccess, setOpenSuccess] = useState(false);
	const toggleSuccess = () => setOpenSuccess((s) => !s);
	const [clanValue, setClanValue] = useState('');
	const [labelValue, setLabelValue] = useState('');
	const [clanError, setClanError] = useState<string>();
	const [categoryValue, setCategoryValue] = useState('');
	const [createdChannelId, setCreatedChannelId] = useState<string>('');
	const [categoryError, setCategoryError] = useState<string>();

	useEffect(() => {
		if (clanValue) {
			dispatch(categoriesActions.fetchCategories({ clanId: clanValue }));
		}
	}, [clanValue, dispatch]);

	useEffect(() => {
		if (applicationId) {
			dispatch(getApplicationDetail({ appId: applicationId }));
		}
	}, [applicationId, dispatch]);

	const clans = useSelector(selectAllClans);
	useEffect(() => {
		dispatch(fetchClans({}));
	}, [dispatch]);
	const categories = useAppSelector((state) => selectAllCategories(state, clanValue));

	const clanConfig: SelectFieldConfig = {
		label: 'Clan',
		placeholder: 'Select a clan',
		value: clanValue,
		onChange: (v) => {
			setClanError(undefined);
			setCategoryError(undefined);
			setClanValue(v);
			setCategoryValue('');
		},
		errorMessage: clanError,
		options: clans.map((clan) => ({
			label: clan.clan_name,
			value: clan.id
		}))
	};

	const categoryConfig: SelectFieldConfig = {
		label: 'Category',
		placeholder: 'Select a category',
		value: categoryValue,
		onChange: (v) => {
			setCategoryError(undefined);
			setCategoryValue(v);
		},
		errorMessage: categoryError,
		options: categories.map((mapCategoryToOption) => ({
			label: mapCategoryToOption.category_name,
			value: mapCategoryToOption.id
		}))
	};

	const handleAdd = useCallback(async () => {
		let hasError = false;
		if (!clanValue) {
			setClanError('Please select a clan.');
			hasError = true;
		}
		if (!categoryValue) {
			setCategoryError('Please select a category.');
			hasError = true;
		}
		if (hasError) return;
		const sanitizeLabel = (label: string) =>
			label
				.replace(/[^\p{L}\p{M}\p{N} \-_]/gu, '')
				.normalize('NFC')
				.replace(/\s+/g, ' ')
				.trim()
				.slice(0, 32);

		const data: ApiCreateChannelDescRequest = {
			channel_label: sanitizeLabel(labelValue) || sanitizeLabel(appDetail?.appname || ''),
			app_id: applicationId,
			clan_id: clanValue,
			category_id: categoryValue,
			type: ChannelType.CHANNEL_TYPE_APP,
			channel_private: 0,
			parent_id: '0'
		};

		try {
			const resp = await dispatch(createChannelApp(data)).unwrap();
			if (resp?.channel_id) {
				setCreatedChannelId(resp.channel_id as string);
			}
			toggleSuccess();
		} catch (error: unknown) {
			console.error('Failed to Add App:', error);
			const details = error && typeof error === 'object' ? error : {};
			const status = 'status' in details ? details.status : undefined;
			const message = 'message' in details ? details.message : error;
			const errorMessage = typeof message === 'string' ? message : '';
			const normalizedErrorMessage = errorMessage.toLowerCase();

			const isForbidden = status === 403 || errorMessage.includes('403') || normalizedErrorMessage.includes('forbidden');
			const isDuplicateChannelName = status === 400;

			if (isForbidden) {
				toast.error('You do not have permission to add to this clan. Please choose another clan where you have permission.');
			} else if (isDuplicateChannelName) {
				toast.error('A channel with this name already exists. Please choose another name.');
			} else {
				toast.error(errorMessage || 'Failed to add app. Please try again.');
			}
		}
	}, [applicationId, clanValue, categoryValue, labelValue, dispatch, appDetail]);

	if (openSuccess) {
		const selectedClan = clans.find((clan) => clan.id === clanValue);
		return (
			<ModalSuccess
				name={appDetail?.appname || ''}
				clan={{
					clanId: clanValue,
					clanName: selectedClan?.clan_name || '',
					channelId: createdChannelId,
					isEmpty: false
				}}
			/>
		);
	}

	return (
		<ModalAsk app={appDetail} username={account?.user?.username} onBack={handleOpenModal} onAuthorize={handleAdd}>
			<SelectField {...clanConfig} />
			{clanValue && <SelectField {...categoryConfig} />}
			<TextField label="Channel name" value={labelValue} onChange={setLabelValue} placeholder={appDetail?.appname} />
		</ModalAsk>
	);
});

export default ModalAddApp;
