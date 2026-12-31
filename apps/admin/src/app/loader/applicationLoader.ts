import {
	fetchApplications,
	fetchMezonOauthClient,
	getApplicationDetail,
	getStoreAdminAsync,
	isAdminSessionExpiredError,
	selectApplicationById,
	setCurrentAppId
} from '@mezon/store';
import type { ShouldRevalidateFunction } from 'react-router-dom';
import type { CustomLoaderFunction } from './appLoader';

interface IBotLoaderData {
	applicationId: string;
	application: any;
}

export const applicationLoader: CustomLoaderFunction = async ({ params, dispatch }) => {
	const { applicationId } = params;
	if (!applicationId) {
		throw new Response('Application not found', { status: 404 });
	}

	const store = await getStoreAdminAsync();

	const appsAction = await dispatch(fetchApplications({}));
	if (fetchApplications.rejected.match(appsAction)) {
		if (isAdminSessionExpiredError(appsAction.payload)) {
			return { applicationId, application: null } as IBotLoaderData;
		}
		throw new Error('Failed to load applications');
	}
	const currentApp = selectApplicationById(store.getState(), applicationId);
	if (!currentApp) {
		throw new Response('Application not found', { status: 404 });
	}

	dispatch(setCurrentAppId(applicationId));
	const detailAction = await dispatch(getApplicationDetail({ appId: applicationId }));
	if (getApplicationDetail.rejected.match(detailAction) && isAdminSessionExpiredError(detailAction.payload)) {
		return { applicationId, application: currentApp } as IBotLoaderData;
	}
	const oauthAction = await dispatch(fetchMezonOauthClient({ appId: applicationId, appName: currentApp.appname }));
	if (fetchMezonOauthClient.rejected.match(oauthAction) && isAdminSessionExpiredError(oauthAction.payload)) {
		return { applicationId, application: currentApp } as IBotLoaderData;
	}

	return {
		applicationId,
		application: currentApp
	} as IBotLoaderData;
};

export const shouldRevalidateApplication: ShouldRevalidateFunction = ({ currentParams, nextParams }) => {
	return currentParams.applicationId !== nextParams.applicationId;
};
