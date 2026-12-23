import type { IMessageActionRow, ObserveFn } from '@mezon/utils';
import { EMessageComponentType } from '@mezon/utils';
import React, { Fragment } from 'react';
import { EmbedAnimation } from '../EmbedMessage/components/EmbedAnimation';
import { MessageButton } from './components/MessageButton';
import { MessageSelect } from './components/MessageSelect';

type MessageActionsPanelProps = {
	actionRow: IMessageActionRow;
	messageId: string;
	senderId: string;
	channelId: string;
	observeIntersectionForLoading?: ObserveFn;
};

export const MessageActionsPanel: React.FC<MessageActionsPanelProps> = ({
	actionRow,
	messageId,
	senderId,
	channelId,
	observeIntersectionForLoading
}) => {
	return (
		<div className={'flex flex-row flex-wrap gap-2 py-2'}>
			{actionRow?.components?.map((component) => (
				<Fragment key={component.id}>
					{component.type === EMessageComponentType.BUTTON && (
						<MessageButton
							button={component.component}
							messageId={messageId}
							senderId={senderId}
							buttonId={component.id}
							channelId={channelId}
						/>
					)}
					{component.type === EMessageComponentType.SELECT && (
						<MessageSelect select={component.component} messageId={messageId} senderId={senderId} buttonId={component.id} />
					)}
					{component.type === EMessageComponentType.ANIMATION && (
						<div className="w-full">
							<EmbedAnimation
								url_image={component.component?.url_image}
								url_position={component.component?.url_position}
								pool={component.component?.pool}
								messageId={`${messageId}_${String(component.id).replace(/[^\w-]/g, '_')}`}
								duration={component.component?.duration}
								repeat={component.component?.repeat}
								vertical={component.component?.vertical}
								isResult={component.component?.isResult}
								channelId={channelId}
								observeIntersectionForLoading={observeIntersectionForLoading}
							/>
						</div>
					)}
				</Fragment>
			))}
		</div>
	);
};
