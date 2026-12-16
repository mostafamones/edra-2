import { Image, type ColorValue, type ImageStyle, type StyleProp } from "react-native";

import { useTheme } from "../theme.tsx";

export const ICON_NAMES = [
  "add-01",
  "alert-circle",
  "arrow-down-01",
  "book-open-01",
  "calendar-03",
  "cancel-01",
  "checkmark-circle-02",
  "chevron-left",
  "chevron-right",
  "clock-01",
  "file-edit",
  "full-screen",
  "go-backward-10-sec",
  "go-forward-10-sec",
  "home-07",
  "information-circle",
  "link-01",
  "lock-password",
  "megaphone-01",
  "more-horizontal",
  "notification-02",
  "pause",
  "play",
  "qr-code",
  "refresh",
  "school-01",
  "search-01",
  "smart-phone-01",
  "tick-02",
  "trophy",
  "user-circle",
  "view",
  "view-off",
] as const;

export type IconName = (typeof ICON_NAMES)[number];

const REGULAR_SOURCES: Record<IconName, number> = {
  "add-01": require("./generated/add-01.png"),
  "alert-circle": require("./generated/alert-circle.png"),
  "arrow-down-01": require("./generated/arrow-down-01.png"),
  "book-open-01": require("./generated/book-open-01.png"),
  "calendar-03": require("./generated/calendar-03.png"),
  "cancel-01": require("./generated/cancel-01.png"),
  "checkmark-circle-02": require("./generated/checkmark-circle-02.png"),
  "chevron-left": require("./generated/chevron-left.png"),
  "chevron-right": require("./generated/chevron-right.png"),
  "clock-01": require("./generated/clock-01.png"),
  "file-edit": require("./generated/file-edit.png"),
  "full-screen": require("./generated/full-screen.png"),
  "go-backward-10-sec": require("./generated/go-backward-10-sec.png"),
  "go-forward-10-sec": require("./generated/go-forward-10-sec.png"),
  "home-07": require("./generated/home-07.png"),
  "information-circle": require("./generated/information-circle.png"),
  "link-01": require("./generated/link-01.png"),
  "lock-password": require("./generated/lock-password.png"),
  "megaphone-01": require("./generated/megaphone-01.png"),
  "more-horizontal": require("./generated/more-horizontal.png"),
  "notification-02": require("./generated/notification-02.png"),
  pause: require("./generated/pause.png"),
  play: require("./generated/play.png"),
  "qr-code": require("./generated/qr-code.png"),
  refresh: require("./generated/refresh.png"),
  "school-01": require("./generated/school-01.png"),
  "search-01": require("./generated/search-01.png"),
  "smart-phone-01": require("./generated/smart-phone-01.png"),
  "tick-02": require("./generated/tick-02.png"),
  trophy: require("./generated/trophy.png"),
  "user-circle": require("./generated/user-circle.png"),
  view: require("./generated/view.png"),
  "view-off": require("./generated/view-off.png"),
};

export function iconSource(name: IconName): number {
  return REGULAR_SOURCES[name];
}

export type IconProps = {
  name: IconName;
  size?: number;
  color?: ColorValue;
  /** Slight optical nudge for directional glyphs such as the play triangle or magnifier. */
  opticallyCenter?: boolean;
  style?: StyleProp<ImageStyle>;
};

export function Icon({ name, size = 20, color, opticallyCenter = false, style }: IconProps) {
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
      style={[
        { width: size, height: size, tintColor: color ?? colors.foreground },
        opticalOffset,
        style,
      ]}
    />
  );
}
