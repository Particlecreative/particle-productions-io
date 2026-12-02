import clsx from 'clsx';
import { avatarColor, initials } from './commentUtils';

const SIZES = { xs: 'w-5 h-5 text-[9px]', sm: 'w-6 h-6 text-[10px]', md: 'w-7 h-7 text-[11px]', lg: 'w-8 h-8 text-xs' };

/** Round initials (or a picture) for a person's name. */
export default function Avatar({ name, url, size = 'sm', className }) {
  const cls = clsx('rounded-full shrink-0 flex items-center justify-center font-semibold text-white select-none ring-2 ring-white', SIZES[size] || SIZES.sm, className);
  if (url) return <img src={url} alt="" className={clsx(cls, 'object-cover')} loading="lazy" />;
  return (
    <span className={cls} style={{ background: avatarColor(name) }} aria-hidden="true">
      {initials(name)}
    </span>
  );
}
