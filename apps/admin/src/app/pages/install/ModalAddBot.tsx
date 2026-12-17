import {
	addBotChat,
	fetchClans,
	getApplicationDetail,
	selectAllAccount,
	selectAllClans,
	selectAppDetail,
	selectChannelsByClanId,
	useAppDispatch,
	type ChannelsEntity
} from '@mezon/store';
import { ChannelType } from 'mezon-js';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { useSelector } from 'react-redux';
import { toast } from 'react-toastify';

import ModalAsk from './components/ModalAsk';
import ModalSuccess from './components/ModalSuccess';
import type { SelectFieldConfig } from './components/SelectField';
import SelectField from './components/SelectField';

enum RequestStatusSuccess {
	Fulfill = 'fulfilled'
}

type ModalAddBotProps = {
	applicationId: string;
	handleOpenModal: () => void;
};

const ModalAddBot = memo(({ applicationId, handleOpenModal }: ModalAddBotProps) => {
	const clans = useSelector(selectAllClans);
	const dispatch = useAppDispatch();
	const account = useSelector(selectAllAccount);
	const appDetail = useSelector(selectAppDetail);
	const [openSuccess, setOpenSuccess] = useState(false);
	const toggleSuccess = () => setOpenSuccess((s) => !s);

	const [clanValue, setClanValue] = useState('');
	const [clanError, setClanError] = useState<string>();

	const channels = useSelector((state: unknown) => (clanValue ? selectChannelsByClanId(state as never, clanValue) : []));

	const defaultChannelId = useMemo(() => {
		if (!clanValue || channels.length === 0) return null;
		const defaultChannel = channels.find(
			(channel: ChannelsEntity) => channel.parent_id === '0' && channel.type === ChannelType.CHANNEL_TYPE_CHANNEL
		);
		return defaultChannel ? defaultChannel.id : null;
	}, [clanValue, channels]);

	useEffect(() => {
		dispatch(fetchClans({}));
	}, [dispatch]);

	useEffect(() => {
		if (applicationId) {
			dispatch(getApplicationDetail({ appId: applicationId }));
		}
	}, [applicationId, dispatch]);

	const clanConfig: SelectFieldConfig = {
		label: 'Clan',
		placeholder: 'Select a clan',
		value: clanValue,
		onChange: (v) => {
			setClanError(undefined);
			setClanValue(v);
		},
		errorMessage: clanError,
		options: clans.map((clan) => ({
			label: clan.clan_name,
			value: clan.id
		}))
	};

	const handleAdd = useCallback(async () => {
		let hasError = false;
		if (!clanValue) {
			setClanError('Please select a clan.');
			hasError = true;
		}
		if (hasError) return;

		const cleanAppId = applicationId.replace(/\s+/g, ' ').trim();
		const cleanClanId = clanValue.replace(/\s+/g, ' ').trim();

		try {
			const resp = await dispatch(
				addBotChat({
					appId: cleanAppId,
					clanId: cleanClanId
				})
			);

			if (resp.meta.requestStatus === RequestStatusSuccess.Fulfill) {
				toggleSuccess();
			} else {
				toast.error('You are not the owner of this clan. Please choose your own clan.');
			}
		} catch (error: unknown) {
			console.error('Add bot failed:', error);
			toast.error('Add bot failed. Refresh the page and try again.');
		}
	}, [applicationId, clanValue, dispatch]);

	if (openSuccess) {
		const selectedClan = clans.find((clan) => clan.id === clanValue);
		return (
			<ModalSuccess
				name={appDetail?.appname || ''}
				clan={{
					clanId: clanValue,
					clanName: selectedClan?.clan_name || '',
					channelId: defaultChannelId || undefined,
					isEmpty: false
				}}
			/>
		);
	}

	return (
		<ModalAsk app={appDetail} username={account?.user?.username} onBack={handleOpenModal} onAuthorize={handleAdd} isBot>
			<SelectField {...clanConfig} />
		</ModalAsk>
	);
});

export default ModalAddBot;
