import { useCallback, useState } from 'react';
import useSession from './useSession';
import { useSearchParams } from 'react-router-dom';
import { readListQuery, writeListQuery } from '../utils/listQuery';

// The URL is the single source of truth for a list's sort, page, view and filters: the state is
// read from it on every render, and updates write back to it. `replace` keeps Back meaning
// "the previous page", not "the previous sort".
export default function useListQuery(defaults, allowed) {
  const [searchParams, setSearchParams] = useSearchParams();
  const query = readListQuery(searchParams, defaults, allowed);

  const { accountKey } = useSession();
  // Typing updates immediately. History navigation can replace the query without typing.
  const [searchDraft, setSearchDraft] = useState(query.q);
  const [previousSearch, setPreviousSearch] = useState(query.q);
  if (query.q !== previousSearch) {
    setPreviousSearch(query.q);
    setSearchDraft(query.q);
  }

  // Functional form, so two updates in one handler both apply.
  const updateQuery = patch => setSearchParams(
    current => writeListQuery({ ...readListQuery(current, defaults, allowed), ...patch }, defaults),
    { replace: true },
  );

  // Sorting and switching views can reuse the mounted rows. A different page or filter
  // must hide them immediately, even on the render before the fetch effect runs.
  const resultKey = JSON.stringify({ ...query, accountKey, sort: undefined, order: undefined, view: undefined });
  const sortKey = JSON.stringify([query.sort, query.order]);
  const [settled, setSettled] = useState(null);
  const [updating, setUpdating] = useState(true);
  const pending = resultKey !== settled?.resultKey || searchDraft !== query.q;
  const setLoading = useCallback(value => {
    if (!value) setSettled({ resultKey, sortKey });
    setUpdating(value);
  }, [resultKey, sortKey]);
  return [query, updateQuery, { pending, loading: pending || sortKey !== settled?.sortKey || updating, setLoading, searchDraft, setSearchDraft }];
}
