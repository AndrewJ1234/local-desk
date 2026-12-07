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
  await d.markDone();
  d.startTour();
}
