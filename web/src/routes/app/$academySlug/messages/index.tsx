import { createFileRoute } from "@tanstack/react-router";
import { ParentMessagesPage } from "@/modules/family";

function Page() { return <ParentMessagesPage />; }

export const Route = createFileRoute("/app/$academySlug/messages/")({ component: Page });
