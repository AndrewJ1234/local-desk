export interface FirstLaunchDeps {
  onboarded: () => Promise<boolean>;
  openWelcome: () => Promise<void>;
  markDone: () => Promise<void>;
  startTour: () => void;
}

export async function firstLaunch(d: FirstLaunchDeps): Promise<void> {
  if (await d.onboarded()) return;
  try {
    await d.openWelcome();
  } catch (err) {
    console.error("welcome note failed", err);
  }
  try {
    await d.markDone();
  } catch (err) {
    console.error("saving onboarding failed", err);
  }
  d.startTour();
}
