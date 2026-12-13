import { IconChevronDown, IconUsers } from "@/components/shared/icons";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { describeAudience } from "./workspace/names";

import type { ReactNode } from "react";
import { Controller, useFormContext, useWatch } from "react-hook-form";

import { LevelTrackSelect } from "@/components/shared/level-track";
import { SectionHeader } from "@/components/shared/section-header";
import { Segmented } from "@/components/shared/segmented";
import {
  Combobox, ComboboxChip, ComboboxChips, ComboboxChipsInput, ComboboxContent, ComboboxEmpty, ComboboxItem, ComboboxList,
  ComboboxValue, useComboboxAnchor,
} from "@/components/ui/combobox";
import { Field, FieldError } from "@/components/ui/field";
import type { Group, Level, Track } from "@/modules/groups";

/** The form values every audience picker reads and writes. `""` means no audience chosen yet. */
export type AudienceValues = {
  audience: "" | "level" | "program" | "groups";
  levelId: string;
  trackId: string;
  groupIds: string[];
};

type Props = {
  /** Prefix of the field ids, such as "exam". */
  idPrefix: string;
  groups: Group[];
  levels: Level[];
  tracks: Track[];
  levelNames: Record<string, string>;
  disabled?: boolean;
  /** Offers “Decide later”: the audience may stay empty while the work is being prepared. */
  optional?: boolean;
  /** The advisory count of matching students, shown once the audience is complete. */
  count?: ReactNode;
  levelTrackClassName?: string;
  /** A section title to set beside the audience switch, which then keeps its natural width. */
  title?: string;
  compact?: boolean;
};

type Option = { value: string; label: string; hint: string };
type Kind = "none" | "groups" | "program";

/** Who it's for: selected groups, or a level optionally narrowed to one track. */
export function AudienceFields({ idPrefix, groups, levels, tracks, levelNames, disabled, optional, count, levelTrackClassName, title, compact }: Props) {
  const { control, setValue, formState: { errors } } = useFormContext<AudienceValues>();
  const [audience, trackId] = useWatch({ control, name: ["audience", "trackId"] });
  const kind: Kind = audience === "" ? "none" : audience === "groups" ? "groups" : "program";
  const trackNames = new Map(tracks.map((track) => [track.id, track.name]));
  const clear = { shouldDirty: true, shouldValidate: false } as const;

  function changeKind(next: Kind) {
    if (next === kind) return;
    setValue("audience", next === "none" ? "" : next === "groups" ? "groups" : "level", clear);
    setValue("levelId", "", clear);
    setValue("trackId", "", clear);
    setValue("groupIds", [], clear);
  }

  const groupOptions: Option[] = groups.map((group) => ({
    value: group.id,
    label: group.name,
    hint: `${levelNames[group.level_id] ?? group.level_id}${group.track_id && trackNames.get(group.track_id) ? ` · ${trackNames.get(group.track_id)}` : ""}`,
  }));
  const kinds: { value: Kind; label: string }[] = [
    ...(optional ? [{ value: "none" as const, label: "Decide later" }] : []),
    { value: "program", label: "Level / track" },
    { value: "groups", label: "Groups" },
  ];

  const switcher = <Segmented label="Audience" value={kind} options={kinds} onChange={changeKind} disabled={disabled} fill={!title} />;

  return (
    <div className={compact ? "flex flex-col gap-2" : "flex flex-col gap-5"}>
      {title ? <SectionHeader unpadded title={title} action={switcher} /> : switcher}

      {kind === "groups" && (
        <Field data-invalid={Boolean(errors.groupIds) || undefined}>
          <Controller
            control={control}
            name="groupIds"
            render={({ field }) => <GroupPicker id={`${idPrefix}-groups`} options={groupOptions} value={field.value} onChange={field.onChange} disabled={disabled} />}
          />
          <FieldError>{errors.groupIds?.message}</FieldError>
        </Field>
      )}
      {kind === "program" && (
        <Controller
          control={control}
          name="levelId"
          render={({ field }) => (
            <LevelTrackSelect
              id={idPrefix} levels={levels} tracks={tracks} levelNames={levelNames} disabled={disabled} className={levelTrackClassName}
              levelId={field.value} trackId={trackId}
              levelError={errors.levelId?.message} trackError={errors.trackId?.message}
              onChange={(next) => {
                field.onChange(next.levelId);
                setValue("trackId", next.trackId, clear);
                setValue("audience", next.trackId ? "program" : "level", clear);
              }}
            />
          )}
        />
      )}
      <FieldError>{errors.audience?.message}</FieldError>
      {kind !== "none" && !disabled && count}
    </div>
  );
}

function GroupPicker({ id, options, value, onChange, disabled }: {
  id: string; options: Option[]; value: string[]; onChange: (ids: string[]) => void; disabled?: boolean;
}) {
  const anchor = useComboboxAnchor();
  // Saved ids of groups archived since keep a chip so they can be removed.
  const selected = value.map((groupId) => options.find((option) => option.value === groupId) ?? { value: groupId, label: "Archived group", hint: "" });
  return (
    <Combobox
      multiple
      autoHighlight
      disabled={disabled}
      items={options}
      value={selected}
      onValueChange={(next: Option[]) => onChange(next.map((option) => option.value))}
      itemToStringLabel={(option: Option) => option.label}
      isItemEqualToValue={(a: Option, b: Option) => a.value === b.value}
    >
      <ComboboxChips ref={anchor} className="w-full">
        <ComboboxValue>
          {(values: Option[]) => (
            <>
              {values.map((option) => <ComboboxChip key={option.value}>{option.label}</ComboboxChip>)}
              <ComboboxChipsInput id={id} placeholder={values.length > 0 ? "" : "Choose groups"} aria-label="Groups" />
            </>
          )}
        </ComboboxValue>
      </ComboboxChips>
      {/* May open in a modal sheet, which disables pointer events outside itself. */}
      <ComboboxContent anchor={anchor} className="pointer-events-auto">
        <ComboboxEmpty>No matching groups.</ComboboxEmpty>
        <ComboboxList>
          {(option: Option) => (
            <ComboboxItem key={option.value} value={option}>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate">{option.label}</span>
                <span className="truncate text-xs text-muted-foreground">{option.hint}</span>
              </span>
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}

export function AudienceMenu(props: Props) {
  const { control, formState: { errors } } = useFormContext<AudienceValues>();
  const [audience, levelId, trackId, groupIds] = useWatch({ control, name: ["audience", "levelId", "trackId", "groupIds"] });
  const groupNames = new Map(props.groups.map((group) => [group.id, group.name]));
  const selectedGroups = audience === "groups" ? groupIds.map((id) => groupNames.get(id) ?? "Archived group") : [];
  const label = selectedGroups.length ? `${selectedGroups.length} ${selectedGroups.length === 1 ? "group" : "groups"}` : describeAudience({ audience, levelId, trackId, groupIds }, {
    levelNames: props.levelNames,
    trackNames: new Map(props.tracks.map((track) => [track.id, track.name])),
    groupNames,
  });
  const error = errors.audience ?? errors.levelId ?? errors.trackId ?? errors.groupIds;
  return (
    <>
      <Popover>
        <Tooltip>
          <TooltipTrigger asChild>
            <PopoverTrigger asChild>
              <Button type="button" size="xs" variant="ghost" aria-label={label ? "Audience, " + label : "Audience"}
                className="max-w-64 text-muted-foreground" aria-invalid={Boolean(error)}>
                <IconUsers /><span className="truncate">{label || "Audience"}</span><IconChevronDown />
              </Button>
            </PopoverTrigger>
          </TooltipTrigger>
          {selectedGroups.length > 0 && <TooltipContent className="max-w-72">{selectedGroups.join(", ")}</TooltipContent>}
        </Tooltip>
        <PopoverContent align="end" className="w-88 max-w-[calc(100vw-2rem)] p-2">
          <AudienceFields {...props} compact levelTrackClassName="gap-2" />
        </PopoverContent>
      </Popover>
      <FieldError>{error?.message}</FieldError>
    </>
  );
}
