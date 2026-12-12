import { selectAllClans } from '@mezon/store';
import { generateE2eId } from '@mezon/utils';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import Select from 'react-select';
import SettingUserClanProfileEdit from './SettingUserClanProfileEdit';

interface SettingUserClanProfileEditProps {
	clanId: string;
}

const SettingRightClan: React.FC<SettingUserClanProfileEditProps> = ({ clanId }) => {
	const { t } = useTranslation('profileSetting');
	const clans = useSelector(selectAllClans);
	const [flagOption, setFlagOption] = useState<boolean>(false);
	const [selectedClanId, setSelectedClanId] = useState<string | undefined>(clanId as string);

	return (
		<div className="flex flex-col">
			<div className="flex flex-col xl:flex-row gap-x-1 text-sm font-normal">
				<p className="">{t('showProfilesDescription')}</p>
			</div>
			<p className="mt-[20px] font-bold text-sm  tracking-wide">{t('chooseAClan')}</p>

			<Select
				data-e2e={generateE2eId(`user_setting.profile.clan_profile.select`)}
				classNames={{
					menuList: () => 'thread-scroll'
				}}
				className=" mt-1 text-theme-primary-active bg-input-secondary rounded-lg	"
				classNamePrefix="select"
				value={
					clans.find((clan) => clan.id === selectedClanId)
						? { value: selectedClanId, label: clans.find((clan) => clan.id === selectedClanId)?.clan_name }
						: null
				}
				isDisabled={flagOption}
				isLoading={false}
				isClearable={false}
				isRtl={false}
				isSearchable={true}
				name="clan"
				options={clans.map((clan) => ({ value: clan.id, label: clan.clan_name }))}
				onChange={(option: any) => setSelectedClanId(option.value)}
				styles={{
					control: (provided: any, state: any) => ({
						...provided,
						backgroundColor: 'var(--bg-input-secondary)',
						borderColor: state.isFocused ? 'var(--focus-input, var(--mz-orbit))' : 'var(--border-primary)',
						boxShadow: 'none',
						borderRadius: '8px',
						color: 'var(--text-secondary)',
						'&:hover': {
							borderColor: state.isFocused ? 'var(--focus-input, var(--mz-orbit))' : 'var(--border-primary)'
						}
					}),
					menu: (provided: any) => ({
						...provided,
						backgroundColor: 'var(--bg-option-theme)',
						border: '1px solid var(--border-primary)',
						borderRadius: '10px',
						boxShadow: 'var(--mz-shadow-card, 0 12px 32px rgba(0, 0, 0, 0.28))',
						overflow: 'hidden',
						zIndex: 40
					}),
					option: (provided: any, state: any) => ({
						...provided,
						backgroundColor: state.isFocused ? 'var(--bg-option-active)' : '',
						color: 'var(--text-secondary)'
					}),
					multiValue: (provided: any) => ({
						...provided,
						backgroundColor: 'var(--bg-tertiary)'
					}),
					multiValueLabel: (provided: any) => ({
						...provided,
						color: 'var(--text-secondary)'
					}),
					multiValueRemove: (provided: any) => ({
						...provided,
						color: 'var(--mz-danger, #fa6863)',
						':hover': {
							backgroundColor: 'var(--bg-tertiary)',
							color: 'var(--text-secondary)'
						}
					}),
					indicatorSeparator: (provided: any) => ({
						...provided,
						backgroundColor: 'var(--border-primary)'
					}),
					dropdownIndicator: (provided: any) => ({
						...provided,
						color: 'var(--mz-icon, var(--text-theme-primary))'
					}),
					input: (provided: any) => ({
						...provided,
						color: 'var(--text-secondary)'
					}),
					singleValue: (provided: any) => ({
						...provided,
						color: 'var(--text-secondary)'
					})
				}}
			/>

			<SettingUserClanProfileEdit flagOption={flagOption} setFlagOption={setFlagOption} clanId={selectedClanId ?? ''} />
		</div>
	);
};
export default SettingRightClan;
