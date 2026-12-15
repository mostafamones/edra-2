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
  "home-07",
  "information-circle",
  "lock-password",
  "megaphone-01",
  "more-horizontal",
  "notification-02",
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
  "home-07": require("./generated/home-07.png"),
  "information-circle": require("./generated/information-circle.png"),
  "lock-password": require("./generated/lock-password.png"),
  "megaphone-01": require("./generated/megaphone-01.png"),
  "more-horizontal": require("./generated/more-horizontal.png"),
  "notification-02": require("./generated/notification-02.png"),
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

const BOLD_SOURCES: Record<IconName, number> = {
  "add-01": require("./generated/bold/add-01.png"),
  "alert-circle": require("./generated/bold/alert-circle.png"),
  "arrow-down-01": require("./generated/bold/arrow-down-01.png"),
  "book-open-01": require("./generated/bold/book-open-01.png"),
  "calendar-03": require("./generated/bold/calendar-03.png"),
  "cancel-01": require("./generated/bold/cancel-01.png"),
  "checkmark-circle-02": require("./generated/bold/checkmark-circle-02.png"),
  "chevron-left": require("./generated/bold/chevron-left.png"),
  "chevron-right": require("./generated/bold/chevron-right.png"),
  "clock-01": require("./generated/bold/clock-01.png"),
  "file-edit": require("./generated/bold/file-edit.png"),
  "home-07": require("./generated/bold/home-07.png"),
  "information-circle": require("./generated/bold/information-circle.png"),
  "lock-password": require("./generated/bold/lock-password.png"),
  "megaphone-01": require("./generated/bold/megaphone-01.png"),
  "more-horizontal": require("./generated/bold/more-horizontal.png"),
  "notification-02": require("./generated/bold/notification-02.png"),
  play: require("./generated/bold/play.png"),
  "qr-code": require("./generated/bold/qr-code.png"),
  refresh: require("./generated/bold/refresh.png"),
  "school-01": require("./generated/bold/school-01.png"),
  "search-01": require("./generated/bold/search-01.png"),
  "smart-phone-01": require("./generated/bold/smart-phone-01.png"),
  "tick-02": require("./generated/bold/tick-02.png"),
  trophy: require("./generated/bold/trophy.png"),
  "user-circle": require("./generated/bold/user-circle.png"),
  view: require("./generated/bold/view.png"),
  "view-off": require("./generated/bold/view-off.png"),
};

export function iconSource(name: IconName, bold = false): number {
  return (bold ? BOLD_SOURCES : REGULAR_SOURCES)[name];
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
  const { colors, boldText } = useTheme();
  const opticalOffset: ImageStyle | undefined =
    opticallyCenter && name === "play"
      ? { transform: [{ translateX: Math.max(1, Math.round(size * 0.08)) }] }
      : opticallyCenter && name === "search-01"
        ? { transform: [{ translateY: -0.5 }] }
        : undefined;

  return (
    <Image
      source={iconSource(name, boldText)}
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
