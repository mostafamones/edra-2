import type { ReactNode } from "react";

const academy = { id: "preview-academy", name: "Mones Academy · أكاديمية مونس" };
const inPreviewAcademy = (academyId: string) => academyId === academy.id;

export const useAuth = () => ({ user: { id: "preview-staff" }, activeAcademy: academy, academies: [academy] });
export const useAcademyScope = () => inPreviewAcademy;
export const AcademyGate = ({ children }: { children: (value: typeof academy) => ReactNode }) => children(academy);
