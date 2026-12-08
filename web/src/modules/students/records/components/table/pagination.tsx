import { ListPagination } from "@/components/shared/list-pagination";
import { PAGE_SIZES, type PageSize } from "../../list-params";

type Props = { pageIndex: number; pageSize: PageSize; total: number; onPageChange: (pageIndex: number) => void; onPageSizeChange: (pageSize: PageSize) => void; disabled?: boolean };

/** The shared list pagination with the students list's page sizes. */
export function StudentsPagination(props: Props) {
  return <ListPagination label="Student pages" empty="No students" pageSizes={PAGE_SIZES} className="-mt-1 px-2" {...props} />;
}
