import { Icon } from './Icon';
export const Logo = ({ small = false }: { small?: boolean }) => (
  <div className={`logo ${small ? 'small' : ''}`} aria-hidden="true"><Icon name="calendar" size={small ? 13 : 20} /></div>
);
