export const description = "Create one academic observation for an existing registered synthetic student";
export const writes = true;
export const params = {
  student: { description: "Annual student record ID from call students", required: true },
  audience: { description: "Sharing choice", choices: ["staff", "student", "parent", "both"], default: "staff" },
  body: { description: "Note text", default: "Your working has improved. Revisit the final substitution example." },
};

export default async function run(ctx, { student, audience, body }) {
  return ctx.call("note.create", {
    studentRecordId: student, key: ctx.key("academic-note"), body,
    student: audience === "student" || audience === "both",
    parent: audience === "parent" || audience === "both",
  });
}
