import { Home } from 'lucide-react';
import { ButtonIcon } from '../../ui/button-icon';
import { ProfileIcon } from '@/components/profile-icons';

export function Bar() {
  return (
    <nav>
      <Home />
      <ButtonIcon />
      <ProfileIcon />
    </nav>
  );
}
