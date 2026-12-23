
import { AppStateSlice } from 'stores/types';
import { createSlice, PayloadAction } from '@reduxjs/toolkit';
import { updateUiSettings } from 'stores/base/Settings';

const initialState: AppStateSlice = {
  isLocked: false,
  isDisplayConfirmation: true,
  isDisplayMktCampaign: false,
  isUiSettingsLoaded: false,
};

const appStateSlice = createSlice({
  initialState,
  name: 'appState',
  reducers: {
    updateLockState(state, action: PayloadAction<boolean>) {
      state.isLocked = action.payload;
    },
    toggleConfirmationDisplayState(state) {
      state.isDisplayConfirmation = !state.isDisplayConfirmation;
    },
    updateMktCampaignStatus(state, action: PayloadAction<boolean>) {
      state.isDisplayMktCampaign = action.payload;
    },
  },
  extraReducers: builder => {
    // Kept here rather than in the settings slice: that slice is persisted, so anything it says
    // about "loaded" is restored from the previous session before the runner has sent anything.
    builder.addCase(updateUiSettings, state => {
      state.isUiSettingsLoaded = true;
    });
  },
});

export const { updateLockState, updateMktCampaignStatus } = appStateSlice.actions;
export default appStateSlice.reducer;
