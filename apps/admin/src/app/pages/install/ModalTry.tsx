import { selectAllAccount } from '@mezon/store';
import { useCallback, useState } from 'react';
import { useSelector } from 'react-redux';
import ModalAsk from './components/ModalAsk';
import ModalSuccess from './components/ModalSuccess';

type ModalTryProps = {
	nameApp?: string;
	handleOpenModal: () => void;
};

const ModalTry = (props: ModalTryProps) => {
	const { nameApp, handleOpenModal } = props;
	const account = useSelector(selectAllAccount);

	const [openModalSuccess, setOpenModalSuccess] = useState(false);
	const handleModalSuccess = useCallback(() => {
		setOpenModalSuccess(!openModalSuccess);
	}, [openModalSuccess]);

	return !openModalSuccess ? (
		<ModalAsk app={{ appname: nameApp }} username={account?.user?.username} onBack={handleOpenModal} onAuthorize={handleModalSuccess} />
	) : (
		<ModalSuccess name={nameApp} isModalTry />
	);
};

export default ModalTry;
