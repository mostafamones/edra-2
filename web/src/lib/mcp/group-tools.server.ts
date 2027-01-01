import "@tanstack/react-start/server-only";
import { z } from "zod";
import { archiveGroup, createGroup, restoreGroup, updateGroup } from "@/modules/groups/actions.server";
import { getGroupAs, listGroupsAs } from "@/modules/groups/read.server";
import { academyId, audit, check, lowRisk, unwrap, type ToolKit } from "./toolkit.server";

/**
 * Groups of the open year. Management is for Owners, Head Admins and Admins (rechecked by the domain); archiving is
 * reversible and refused while schedules or student records use the group, so changes run directly.
 */

const groupId = z.guid().describe("Group id from list_groups.");
const fields = {
  name: z.string().trim().min(2).max(100), levelId: z.string().min(1).max(40).describe("Level id from list_groups levels."),
  trackId: z.guid().nullable().default(null).describe("Track id from list_groups tracks, or null."),
  capacity: z.number().int().positive().nullable().default(null), notes: z.string().trim().max(2000).nullable().default(null),
};

export function registerGroupTools({ server, context, respond, read, write, academy }: ToolKit) {
  const { authority } = context;

  server.registerTool("list_groups", {
    title: "List groups", description: "List the open year's groups with level, track, capacity, active student count, planned meetings and updatedAt (needed to edit), plus the academy's levels and tracks. Only in-person students belong to groups; online-only students never do, so group counts don't add up to the academy's student total.",
    inputSchema: z.strictObject({ academyId, archive: z.enum(["active", "archived", "all"]).default("active") }), ...read,
  }, ({ academyId: id, archive }) => respond(async () => ({ ...unwrap(await listGroupsAs(authority, academy(id), archive)) })));

  server.registerTool("get_group", {
    title: "Read group", description: "Read a group with its planned meetings and active roster (student record id, name, student code, participation). No phone numbers.",
    inputSchema: z.strictObject({ academyId, groupId }), ...read,
  }, ({ academyId: id, groupId: group }) => respond(async () => ({ ...unwrap(await getGroupAs(authority, academy(id), group)) })));

  if (!context.canEdit) return;

  server.registerTool("create_group", {
    title: "Create group", description: "Create a group in the open year (Owners, Head Admins and Admins). Names are unique among active groups of a level.",
    inputSchema: z.strictObject({ academyId, ...fields }), ...write(lowRisk),
  }, ({ academyId: id, ...input }) => respond(async () => {
    const target = academy(id);
    const result = check(await createGroup({ academyId: target, ...input }, authority));
    audit(context, target, "group.create", result.id ?? "");
    return { id: result.id, updatedAt: result.updatedAt };
  }));

  server.registerTool("update_group", {
    title: "Edit group", description: "Replace a group's name, level, track, capacity and notes, against updatedAt from list_groups or get_group; a group changed since is refused. Level or track can't change while schedules or students use the group.",
    inputSchema: z.strictObject({ academyId, groupId, expectedUpdatedAt: z.string().min(1).max(64), ...fields }), ...write(lowRisk),
  }, ({ academyId: id, groupId: group, expectedUpdatedAt, ...input }) => respond(async () => {
    const target = academy(id);
    const result = check(await updateGroup(group, { academyId: target, ...input }, authority, expectedUpdatedAt));
    audit(context, target, "group.update", group);
    return { id: group, updatedAt: result.updatedAt };
  }));

  server.registerTool("set_group_archived", {
    title: "Archive or restore group", description: "Archive a group (refused while schedules or student records use it) or restore an archived one (Owners, Head Admins and Admins).",
    inputSchema: z.strictObject({ academyId, groupId, archived: z.boolean() }), ...write(lowRisk),
  }, ({ academyId: id, groupId: group, archived }) => respond(async () => {
    const target = academy(id);
    check(archived ? await archiveGroup(target, group, authority) : await restoreGroup(target, group, authority));
    audit(context, target, archived ? "group.archive" : "group.restore", group);
    return { id: group, archived };
  }));
}
