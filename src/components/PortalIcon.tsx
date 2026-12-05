import React from 'react';
import {
  HeartHandshake,
  BookOpen,
  GraduationCap,
  Users,
  UserCheck,
  Award,
  Sparkles,
  Building,
  Heart,
  Star,
  Briefcase,
  ShieldCheck,
} from 'lucide-react';

export interface PortalIconOption {
  id: string;
  label: string;
  Icon: React.FC<{ className?: string }>;
}

export const PORTAL_ICON_OPTIONS: PortalIconOption[] = [
  { id: 'HeartHandshake', label: 'همدلی و خیریه', Icon: HeartHandshake },
  { id: 'BookOpen', label: 'قرآن و آموزش', Icon: BookOpen },
  { id: 'GraduationCap', label: 'دوره و تحصیل', Icon: GraduationCap },
  { id: 'UserCheck', label: 'شرکت‌کننده', Icon: UserCheck },
  { id: 'Users', label: 'گروهی و اجتماعی', Icon: Users },
  { id: 'Award', label: 'گواهی و افتخار', Icon: Award },
  { id: 'Sparkles', label: 'ویژه و رویداد', Icon: Sparkles },
  { id: 'Building', label: 'مرکز / مؤسسه', Icon: Building },
  { id: 'Heart', label: 'مهربانی', Icon: Heart },
  { id: 'Star', label: 'برگزیده', Icon: Star },
  { id: 'Briefcase', label: 'طرح و اشتغال', Icon: Briefcase },
  { id: 'ShieldCheck', label: 'اعتماد و امنیت', Icon: ShieldCheck },
];

export const PortalIcon: React.FC<{ name?: string | null; className?: string }> = ({
  name,
  className = 'w-5 h-5',
}) => {
  const found = PORTAL_ICON_OPTIONS.find((item) => item.id === name);
  const Comp = found ? found.Icon : HeartHandshake;
  return <Comp className={className} />;
};
