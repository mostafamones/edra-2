import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import {
  ARTWORK_PRESET_COLORS,
  ArtworkBanner,
  BUNDLED_ARTWORKS,
  Button,
  EmptyState,
  Hairline,
  ICON_NAMES,
  Icon,
  InlineFeedback,
  LAYOUT,
  ListRow,
  LoadingState,
  RADII,
  SPACING,
  Sheet,
  SkeletonBlock,
  StatusBadge,
  Text,
  TextField,
  useTheme,
  type ThemePreference,
} from "../design/index.ts";

const THEME_OPTIONS: readonly { value: ThemePreference; label: string }[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

export function ComponentGallery({ onPreviewBootstrap }: { onPreviewBootstrap: () => void }) {
  const { colors, preference, setPreference, scheme, reducedMotion, boldText } = useTheme();

  const [artworkIndex, setArtworkIndex] = useState(1); // physics/orbit
  const [colorOverride, setColorOverride] = useState<string | null>(null);
  const [phone, setPhone] = useState("100 123 4567");
  const [password, setPassword] = useState("edra-student");
  const [showError, setShowError] = useState(false);
  const [loadingButton, setLoadingButton] = useState(false);
  const [sheetVisible, setSheetVisible] = useState(false);
  const [lastAction, setLastAction] = useState<string | null>(null);

  const selectedArtwork = BUNDLED_ARTWORKS[artworkIndex]!;

  return (
    <SafeAreaView edges={["left", "right", "bottom"]} style={[styles.screen, { backgroundColor: colors.background }]}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
      >
        {/* Header & Theme Switcher */}
        <View style={styles.section}>
          <View style={styles.headerRow}>
            <View style={styles.headerText}>
              <Text variant="overline" tone="muted">
                DEV GALLERY · {scheme.toUpperCase()}
              </Text>
              <Text variant="display">Edra Student UI</Text>
            </View>
            <Button
              label="Bootstrap"
              variant="outline"
              size="sm"
              onPress={onPreviewBootstrap}
            />
          </View>

          <View style={[styles.segmentBar, { backgroundColor: colors.surfaceMuted }]}>
            {THEME_OPTIONS.map((option) => {
              const active = preference === option.value;
              return (
                <Pressable
                  key={option.value}
                  onPress={() => setPreference(option.value)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  style={[
                    styles.segmentItem,
                    active ? { backgroundColor: colors.surface, borderColor: colors.border } : null,
                  ]}
                >
                  <Text
                    variant="label"
                    style={{ color: active ? colors.foreground : colors.mutedForeground }}
                  >
                    {option.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Text variant="caption" tone="muted">
            Reduced motion: {reducedMotion ? "On" : "Off"} · Bold text: {boldText ? "On" : "Off"}
            {lastAction ? ` · Last tap: ${lastAction}` : ""}
          </Text>
        </View>

        <Hairline />

        {/* Typography */}
        <View style={styles.section}>
          <Text variant="section">Typography</Text>
          <View style={styles.stackSm}>
            <Text variant="display">Display · Poppins Bold</Text>
            <Text variant="title">Title · Hi, Maya</Text>
            <Text variant="section">Section · Today</Text>
            <Text variant="cardTitle">Card title · Circular motion</Text>
            <Text variant="body">
              Body (Figtree) · Scales with Dynamic Type and preserves Arabic names like أكاديمية نيوتن.
            </Text>
            <Text variant="caption" tone="muted">
              Caption · Tuesday, 15 December · 4:30 PM
            </Text>
            <Text variant="chromeTitle">Native chrome · System UI font</Text>
          </View>
        </View>

        <Hairline />

        {/* Artwork Banners */}
        <View style={styles.section}>
          <Text variant="section">Academy & Unit Artwork</Text>

          <ArtworkBanner
            artwork={selectedArtwork.id}
            color={colorOverride}
            accessibilityLabel={`Banner preview: ${selectedArtwork.title}`}
          >
            <Text variant="caption" tone="onBanner" style={styles.bannerMeta}>
              Newton Academy
            </Text>
            <Text variant="title" tone="onBanner">
              {selectedArtwork.title}
            </Text>
            <Text variant="caption" tone="onBanner" style={styles.bannerMeta}>
              3 of 8 lessons complete
            </Text>
            <View style={styles.bannerAction}>
              <Button
                label="Continue"
                variant="banner"
                size="sm"
                trailingIcon="chevron-right"
                onPress={() => setLastAction(`Continue (${selectedArtwork.id})`)}
              />
            </View>
          </ArtworkBanner>

          <View style={styles.wrapRow}>
            <Button
              label="Next artwork"
              variant="secondary"
              size="sm"
              leadingIcon="refresh"
              onPress={() => setArtworkIndex((i) => (i + 1) % BUNDLED_ARTWORKS.length)}
            />
            <Button
              label={colorOverride ? "Artwork color" : "Edra green"}
              variant="outline"
              size="sm"
              onPress={() =>
                setColorOverride((prev) => (prev ? null : ARTWORK_PRESET_COLORS[0].color))
              }
            />
          </View>

          <ArtworkBanner
            artwork="retired/unknown-artwork"
            minHeight={108}
            accessibilityLabel="Fallback artwork banner preview"
          >
            <Text variant="overline" tone="onBanner" style={styles.bannerMeta}>
              BUILT-IN FALLBACK
            </Text>
            <Text variant="cardTitle" tone="onBanner">
              Unknown artwork ID resolves safely
            </Text>
          </ArtworkBanner>
        </View>

        <Hairline />

        {/* Buttons */}
        <View style={styles.section}>
          <Text variant="section">Buttons</Text>
          <View style={styles.stackSm}>
            <Button
              label="Sign in"
              variant="primary"
              fullWidth
              loading={loadingButton}
              onPress={() => {
                setLoadingButton(true);
                setLastAction("Primary button");
                setTimeout(() => setLoadingButton(false), 900);
              }}
            />
            <View style={styles.wrapRow}>
              <Button
                label="Secondary"
                variant="secondary"
                size="sm"
                onPress={() => setLastAction("Secondary")}
              />
              <Button
                label="Outline"
                variant="outline"
                size="sm"
                onPress={() => setLastAction("Outline")}
              />
              <Button
                label="Ghost"
                variant="ghost"
                size="sm"
                onPress={() => setLastAction("Ghost")}
              />
              <Button
                label="Destructive"
                variant="destructive"
                size="sm"
                onPress={() => setLastAction("Destructive")}
              />
              <Button label="Disabled" variant="primary" size="sm" disabled />
            </View>
          </View>
        </View>

        <Hairline />

        {/* Inputs */}
        <View style={styles.section}>
          <Text variant="section">Inputs</Text>
          <View style={styles.stackMd}>
            <TextField
              label="Mobile number"
              prefixText="+20"
              keyboardType="phone-pad"
              value={phone}
              onChangeText={setPhone}
              placeholder="100 123 4567"
              error={showError ? "Enter a valid 10-digit Egyptian mobile number." : undefined}
            />
            <TextField
              label="Password"
              leadingIcon="lock-password"
              passwordToggle
              value={password}
              onChangeText={setPassword}
              placeholder="Password"
            />
            <Button
              label={showError ? "Clear validation error" : "Preview validation error"}
              variant="outline"
              size="sm"
              onPress={() => setShowError((prev) => !prev)}
            />
          </View>
        </View>

        <Hairline />

        {/* Full-Width Hairline Rows */}
        <View style={styles.sectionFlush}>
          <View style={styles.sectionHeaderPad}>
            <Text variant="section">List Rows & Hairlines</Text>
          </View>
          <ListRow
            leadingIcon="school-01"
            title="Physics class"
            subtitle="Newton Academy"
            trailingTitle="4:30 PM"
            trailingSubtitle="Room 3"
            showChevron
            showDivider
            onPress={() => setLastAction("Physics class")}
          />
          <ListRow
            leadingIcon="clock-01"
            title="Reading comprehension"
            subtitle="Atlas English"
            trailingTitle="3:00 PM"
            trailingSubtitle="Opens"
            showChevron
            showDivider
            onPress={() => setLastAction("Reading comprehension")}
          />
          <ListRow
            leadingIcon="trophy"
            title="Results"
            subtitle="Latest score"
            trailingTitle="8 / 10"
            showChevron
            showDivider
            onPress={() => setLastAction("Results")}
          />
          <ListRow
            leadingIcon="checkmark-circle-02"
            title="Attendance"
            trailingTitle="24 of 26"
            showChevron
            onPress={() => setLastAction("Attendance")}
          />
        </View>

        <Hairline />

        {/* Sheet */}
        <View style={styles.section}>
          <Text variant="section">Native Sheet</Text>
          <Button
            label="Open sample sheet"
            variant="secondary"
            leadingIcon="megaphone-01"
            onPress={() => setSheetVisible(true)}
          />
        </View>

        <Hairline />

        {/* Status, Feedback, Loading & Empty States */}
        <View style={styles.section}>
          <Text variant="section">Status, Loading & Feedback</Text>
          <View style={styles.wrapRow}>
            <StatusBadge label="Published" tone="success" />
            <StatusBadge label="Due soon" tone="warning" />
            <StatusBadge label="Opens 3:00 PM" tone="info" />
            <StatusBadge label="Overdue" tone="danger" />
            <StatusBadge label="Draft" tone="neutral" />
          </View>

          <InlineFeedback
            tone="info"
            title="Online connection required"
            message="Connect to the internet to refresh your latest lessons and schedule."
            actionLabel="Retry"
            onAction={() => setLastAction("Retry feedback")}
          />

          <InlineFeedback
            tone="danger"
            title="Could not load item"
            message="Please try again in a moment."
          />

          <LoadingState label="Checking updates..." />

          <View style={styles.stackXs}>
            <SkeletonBlock height={16} width="55%" />
            <SkeletonBlock height={14} width="90%" />
            <SkeletonBlock height={14} width="72%" />
          </View>

          <EmptyState
            icon="book-open-01"
            title="No lessons yet"
            message="Published units for this academy will appear here."
            actionLabel="Refresh"
            onAction={() => setLastAction("Empty refresh")}
          />
        </View>

        <Hairline />

        {/* Hugeicons 1.5 Grid */}
        <View style={styles.section}>
          <Text variant="section">Hugeicons 1.5 ({ICON_NAMES.length})</Text>
          <View style={styles.iconGrid}>
            {ICON_NAMES.map((name) => (
              <View
                key={name}
                style={[
                  styles.iconCell,
                  { backgroundColor: colors.surfaceMuted, borderColor: colors.border },
                ]}
              >
                <Icon name={name} size={22} opticallyCenter />
              </View>
            ))}
          </View>
        </View>
      </ScrollView>

      <Sheet
        visible={sheetVisible}
        title="Shared note"
        onClose={() => setSheetVisible(false)}
        footer={
          <Button
            label="Done"
            variant="primary"
            fullWidth
            onPress={() => setSheetVisible(false)}
          />
        }
      >
        <ArtworkBanner artwork="physics/orbit" minHeight={104}>
          <Text variant="cardTitle" tone="onBanner">
            Newton Academy
          </Text>
          <Text variant="caption" tone="onBanner" style={styles.bannerMeta}>
            Physics · Group B
          </Text>
        </ArtworkBanner>
        <Text variant="title">Room change for today</Text>
        <Text variant="body">
          We are meeting in Room 3 on the second floor today. Class starts at 4:30 PM as usual.
        </Text>
      </Sheet>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: SPACING.xxxl,
  },
  section: {
    paddingHorizontal: LAYOUT.screenInset,
    paddingVertical: SPACING.lg,
    gap: SPACING.md,
  },
  sectionFlush: {
    paddingVertical: SPACING.lg,
  },
  sectionHeaderPad: {
    paddingHorizontal: LAYOUT.screenInset,
    marginBottom: SPACING.xs,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACING.sm,
  },
  headerText: {
    flex: 1,
    gap: 2,
  },
  segmentBar: {
    flexDirection: "row",
    borderRadius: RADII.md,
    padding: 4,
    gap: 4,
  },
  segmentItem: {
    flex: 1,
    minHeight: LAYOUT.minTapTarget - 4,
    borderRadius: RADII.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "transparent",
    alignItems: "center",
    justifyContent: "center",
  },
  stackXs: {
    gap: SPACING.xs,
  },
  stackSm: {
    gap: SPACING.sm,
  },
  stackMd: {
    gap: SPACING.md,
  },
  wrapRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: SPACING.xs,
  },
  bannerMeta: {
    opacity: 0.85,
  },
  bannerAction: {
    marginTop: SPACING.xs,
  },
  iconGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: SPACING.xs,
  },
  iconCell: {
    width: LAYOUT.minTapTarget,
    height: LAYOUT.minTapTarget,
    borderRadius: RADII.sm,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
});
