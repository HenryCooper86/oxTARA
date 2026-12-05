// Pagination state hook shared by register views
import { useRef, useState } from "react";

const PAGE_SIZE = 100;

export function useRegisterPage(total: number, initialIndex: () => number) {
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const [requested, setPage] = useState(() => Math.floor(Math.max(0, initialIndex()) / PAGE_SIZE) + 1);
  const page = Math.min(requested, pageCount);
  const start = (page - 1) * PAGE_SIZE;
  const selector = useRef<HTMLSelectElement>(null);
  return { page, pageCount, start, end: Math.min(total, start + PAGE_SIZE), total, setPage, selector };
}
