import { Image, type ColorValue, type ImageStyle, type StyleProp } from "react-native";

import { useTheme } from "../theme.tsx";

export const ICON_NAMES = [
  "add-01",
  "alert-circle",
  "arrow-left-02",
  "arrow-down-01",
  "book-open-01",
  "bookmark-02",
  "calendar-03",
  "calendar-clock",
  "camera-01",
  "cancel-01",
  "checkmark-circle-02",
  "chevron-left",
  "chevron-right",
  "circle",
  "clock-01",
  "dashboard-speed-01",
  "delete-02",
  "file-edit",
  "file-scan",
  "folder-01",
  "full-screen",
  "go-backward-10-sec",
  "go-forward-10-sec",
  "home-07",
  "image-01",
  "information-circle",
  "link-01",
  "lock-password",
  "logout-03",
  "megaphone-01",
  "minus-sign",
  "more-horizontal",
  "next",
  "notebook",
  "notification-02",
  "pause",
  "play",
  "qr-code",
  "refresh",
  "school-01",
  "search-01",
  "search-remove",
  "settings-02",
  "shield-01",
  "smart-phone-01",
  "square-lock-01",
  "text-font",
  "tick-02",
  "timer-02",
  "trophy",
  "user-circle",
  "user-edit-01",
  "view",
  "view-off",
] as const;

export type IconName = (typeof ICON_NAMES)[number];

const REGULAR_SOURCES: Record<IconName, number> = {
  "add-01": require("./generated/add-01.png"),
  "alert-circle": require("./generated/alert-circle.png"),
  "arrow-left-02": require("./generated/arrow-left-02.png"),
  "arrow-down-01": require("./generated/arrow-down-01.png"),
  "book-open-01": require("./generated/book-open-01.png"),
  "bookmark-02": require("./generated/bookmark-02.png"),
  "calendar-03": require("./generated/calendar-03.png"),
  "calendar-clock": require("./generated/calendar-clock.png"),
  "camera-01": require("./generated/camera-01.png"),
  "cancel-01": require("./generated/cancel-01.png"),
  "checkmark-circle-02": require("./generated/checkmark-circle-02.png"),
  "chevron-left": require("./generated/chevron-left.png"),
  "chevron-right": require("./generated/chevron-right.png"),
  circle: require("./generated/circle.png"),
  "clock-01": require("./generated/clock-01.png"),
  "dashboard-speed-01": require("./generated/dashboard-speed-01.png"),
  "delete-02": require("./generated/delete-02.png"),
  "file-edit": require("./generated/file-edit.png"),
  "file-scan": require("./generated/file-scan.png"),
  "folder-01": require("./generated/folder-01.png"),
  "full-screen": require("./generated/full-screen.png"),
  "go-backward-10-sec": require("./generated/go-backward-10-sec.png"),
  "go-forward-10-sec": require("./generated/go-forward-10-sec.png"),
  "home-07": require("./generated/home-07.png"),
  "image-01": require("./generated/image-01.png"),
  "information-circle": require("./generated/information-circle.png"),
  "link-01": require("./generated/link-01.png"),
  "lock-password": require("./generated/lock-password.png"),
  "logout-03": require("./generated/logout-03.png"),
  "megaphone-01": require("./generated/megaphone-01.png"),
  "minus-sign": require("./generated/minus-sign.png"),
  "more-horizontal": require("./generated/more-horizontal.png"),
  next: require("./generated/next.png"),
  notebook: require("./generated/notebook.png"),
  "notification-02": require("./generated/notification-02.png"),
  pause: require("./generated/pause.png"),
  play: require("./generated/play.png"),
  "qr-code": require("./generated/qr-code.png"),
  refresh: require("./generated/refresh.png"),
  "school-01": require("./generated/school-01.png"),
  "search-01": require("./generated/search-01.png"),
  "search-remove": require("./generated/search-remove.png"),
  "settings-02": require("./generated/settings-02.png"),
  "shield-01": require("./generated/shield-01.png"),
  "smart-phone-01": require("./generated/smart-phone-01.png"),
  "square-lock-01": require("./generated/square-lock-01.png"),
  "text-font": require("./generated/text-font.png"),
  "tick-02": require("./generated/tick-02.png"),
  "timer-02": require("./generated/timer-02.png"),
  trophy: require("./generated/trophy.png"),
  "user-circle": require("./generated/user-circle.png"),
  "user-edit-01": require("./generated/user-edit-01.png"),
  view: require("./generated/view.png"),
  "view-off": require("./generated/view-off.png"),
};

export function iconSource(name: IconName): number {
  return REGULAR_SOURCES[name];
}

const TAB_BAR_SOURCES: Partial<Record<IconName, number>> = {
  "home-07": require("./generated/bar/home-07.png"),
  "book-open-01": require("./generated/bar/book-open-01.png"),
  "file-edit": require("./generated/bar/file-edit.png"),
  "search-01": require("./generated/bar/search-01.png"),
};

/** 24pt @1x/@2x/@3x template PNG for native UITabBarItem / Android BottomNavigationView. */
export function tabBarIconSource(name: IconName): number {
  return TAB_BAR_SOURCES[name] ?? REGULAR_SOURCES[name];
}

export type IconProps = {
  name: IconName;
  size?: number;
  color?: ColorValue;
  /** Slight optical nudge for directional glyphs such as the play triangle or magnifier. */
  opticallyCenter?: boolean;
  style?: StyleProp<ImageStyle>;
  onLoadEnd?: () => void;
};

export function Icon({ name, size = 20, color, opticallyCenter = false, style, onLoadEnd }: IconProps) {
  const { colors } = useTheme();
  const opticalOffset: ImageStyle | undefined =
    opticallyCenter && name === "play"
      ? { transform: [{ translateX: Math.max(1, Math.round(size * 0.08)) }] }
      : opticallyCenter && name === "search-01"
        ? { transform: [{ translateY: -0.5 }] }
        : undefined;

  return (
    <Image
      source={iconSource(name)}
      accessible={false}
      resizeMode="contain"
      onLoadEnd={onLoadEnd}
      style={[
        { width: size, height: size, tintColor: color ?? colors.foreground },
        opticalOffset,
        style,
      ]}
    />
  );
}
