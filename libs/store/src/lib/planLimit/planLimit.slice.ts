import type { PayloadAction } from '@reduxjs/toolkit';
import { createSlice } from '@reduxjs/toolkit';

export const PLAN_LIMIT_FEATURE_KEY = 'planLimit';

export type PlanLimitKind = 'emoji' | 'sticker' | 'sound' | 'soundFile' | 'channel' | 'message';
export type PlanLimitBenefitPlan = 'user' | 'clan';

export interface PlanLimitState {
	reached: PlanLimitKind | null;
	benefitPlan: PlanLimitBenefitPlan | null;
}

export const initialPlanLimitState: PlanLimitState = {
	reached: null,
	benefitPlan: null
};

export const planLimitSlice = createSlice({
	name: PLAN_LIMIT_FEATURE_KEY,
	initialState: initialPlanLimitState,
	reducers: {
		show: (state, action: PayloadAction<PlanLimitKind>) => {
			state.reached = action.payload;
		},
		close: (state) => {
			state.reached = null;
		},
		openBenefit: (state, action: PayloadAction<PlanLimitBenefitPlan>) => {
			state.reached = null;
			state.benefitPlan = action.payload;
		},
		benefitOpened: (state) => {
			state.benefitPlan = null;
		}
	}
});

export const planLimitReducer = planLimitSlice.reducer;
export const planLimitActions = planLimitSlice.actions;

export const selectPlanLimitReached = (state: { [PLAN_LIMIT_FEATURE_KEY]?: PlanLimitState }): PlanLimitKind | null =>
	state[PLAN_LIMIT_FEATURE_KEY]?.reached ?? null;

export const selectPlanLimitBenefitPlan = (state: { [PLAN_LIMIT_FEATURE_KEY]?: PlanLimitState }): PlanLimitBenefitPlan | null =>
	state[PLAN_LIMIT_FEATURE_KEY]?.benefitPlan ?? null;
