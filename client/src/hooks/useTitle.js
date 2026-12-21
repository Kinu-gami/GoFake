import { useEffect } from 'react';
import { APP_NAME } from '../constants.js';

export function useTitle(title) {
  useEffect(() => {
    const before = document.title;
    document.title = `${title} · ${APP_NAME}`;
    return () => {
      document.title = before;
    };
  }, [title]);
}
