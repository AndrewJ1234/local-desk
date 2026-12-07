export type Base8 = {
  bg: string;
  side: string;
  raised: string;
  text: string;
  muted: string;
  accent: string;
  string: string;
  keyword: string;
};

const t = <I extends string>(id: I, name: string, second: string, ...c: [string, string, string, string, string, string, string, string]) =>
  ({ id, name, second, base: { bg: c[0], side: c[1], raised: c[2], text: c[3], muted: c[4], accent: c[5], string: c[6], keyword: c[7] } }) as const;

export const THEMES = [
  t("dark", "Dark", "#211c29", "#0d0d0d", "#101111", "#1b1c1d", "#f5f5f7", "#a1a1a6", "#0a84ff", "#fc6a5d", "#fc5fa3"),
  t("light", "Light", "#f5f0e6", "#ffffff", "#f5f5f7", "#e8e8ed", "#1d1d1f", "#6e6e73", "#0a84ff", "#c41a16", "#9b2393"),
  t("pink", "Pink", "#fdeef3", "#ffffff", "#fecad9", "#fbeaf0", "#3b3b3b", "#6b4f59", "#fd4674", "#a31515", "#0000ff"),
  t("neon-night", "Neon Night", "#132a3a", "#12101f", "#0e0c19", "#1d1a30", "#ece8ff", "#9a93c0", "#ff7eb6", "#5ee7ff", "#ff7eb6"),
  t("harbor-lights", "Harbor Lights", "#2a1530", "#140f1c", "#100b17", "#211a2c", "#f3ecff", "#a497b8", "#ffc857", "#ffc857", "#ff5fd2"),
  t("sunny-room", "Sunny Room", "#e4ecdc", "#fbf5ea", "#f3ead9", "#ecdfc8", "#4a3426", "#8a6f5a", "#e88a3c", "#a35d2a", "#c0563b"),
  t("ember", "Ember", "#18202a", "#141110", "#100d0c", "#1f1a17", "#f2e6d8", "#a8988a", "#ff9f43", "#ffcf70", "#ff7a59"),
  t("deep-sea", "Deep Sea", "#132a45", "#0b1622", "#08111b", "#12202f", "#d8e6f2", "#8aa1b5", "#2ec4b6", "#7ee0c3", "#5fa8ff"),
  t("paper", "Paper", "#e3e8ec", "#f7f3ea", "#efe9dc", "#e7e0cf", "#1f1d1a", "#6b655b", "#b4532a", "#7a5c2e", "#b4532a"),
  t("dracula", "Dracula", "#3d2a3f", "#282a36", "#21222c", "#343746", "#f8f8f2", "#9aa0c4", "#bd93f9", "#f1fa8c", "#ff79c6"),
  t("nord", "Nord", "#36433d", "#2e3440", "#272c36", "#3b4252", "#eceff4", "#9aa3b5", "#88c0d0", "#a3be8c", "#81a1c1"),
  t("tokyo-night", "Tokyo Night", "#2a2540", "#1a1b26", "#16161e", "#24283b", "#c0caf5", "#787c99", "#7aa2f7", "#9ece6a", "#bb9af7"),
  t("catppuccin-mocha", "Catppuccin Mocha", "#1f3038", "#1e1e2e", "#181825", "#313244", "#cdd6f4", "#a6adc8", "#cba6f7", "#a6e3a1", "#cba6f7"),
  t("catppuccin-latte", "Catppuccin Latte", "#f7e6dc", "#eff1f5", "#e6e9ef", "#dce0e8", "#4c4f69", "#6c6f85", "#8839ef", "#40a02b", "#8839ef"),
  t("github-dark", "GitHub Dark", "#14261d", "#0d1117", "#010409", "#161b22", "#e6edf3", "#8d96a0", "#2f81f7", "#a5d6ff", "#ff7b72"),
  t("one-dark", "One Dark", "#33303f", "#282c34", "#21252b", "#2c313a", "#abb2bf", "#7f848e", "#61afef", "#98c379", "#c678dd"),
  t("solarized-light", "Solarized Light", "#dcefe8", "#fdf6e3", "#eee8d5", "#e8e1cc", "#586e75", "#93a1a1", "#268bd2", "#2aa198", "#859900"),
  t("gruvbox-dark", "Gruvbox Dark", "#2b3836", "#282828", "#1d2021", "#3c3836", "#ebdbb2", "#a89984", "#fabd2f", "#b8bb26", "#fb4934"),
] as const;

export type ThemeId = (typeof THEMES)[number]["id"];
export type Theme = { id: ThemeId; name: string; second: string; base: Base8 };

export const PIXEL_THEMES: ThemeId[] = ["neon-night", "harbor-lights", "sunny-room"];

export const findTheme = (id: string): Theme | undefined => THEMES.find((x) => x.id === id);

export const themeLabel = (id: ThemeId, customized: boolean): string =>
  findTheme(id)!.name + (customized ? " (custom)" : "");
