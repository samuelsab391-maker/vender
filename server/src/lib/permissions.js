// Catálogo de permissões e padrões por perfil. O proprietário sempre possui todas.
export const PERMISSIONS = {
  'dashboard.view': 'Ver painel e indicadores',
  'appointments.view_all': 'Ver agenda de todos os profissionais',
  'appointments.manage': 'Criar, reagendar e cancelar agendamentos',
  'clients.view': 'Ver clientes',
  'clients.manage': 'Cadastrar e editar clientes',
  'services.manage': 'Gerenciar serviços e categorias',
  'staff.manage': 'Gerenciar profissionais, horários e bloqueios',
  'finance.view': 'Ver financeiro',
  'finance.manage': 'Registrar pagamentos e despesas',
  'reports.view': 'Ver relatórios',
  'notifications.manage': 'Configurar notificações e WhatsApp',
  'settings.manage': 'Configurar funcionamento da empresa',
  'branding.manage': 'Personalizar identidade visual',
  'users.manage': 'Gerenciar usuários e permissões',
  'billing.manage': 'Gerenciar assinatura da plataforma',
  'audit.view': 'Ver registro de atividades',
};

export const ALL_PERMISSIONS = Object.keys(PERMISSIONS);

export const DEFAULT_ROLE_PERMISSIONS = {
  admin: ALL_PERMISSIONS.filter((p) => p !== 'billing.manage'),
  manager: [
    'dashboard.view', 'appointments.view_all', 'appointments.manage', 'clients.view', 'clients.manage',
    'services.manage', 'staff.manage', 'finance.view', 'finance.manage', 'reports.view',
  ],
  staff: ['appointments.manage', 'clients.view'],
};

export const ROLE_LABELS = { owner: 'Proprietário', admin: 'Administrador', manager: 'Gerente', staff: 'Funcionário' };

// Hierarquia: um usuário só gerencia perfis abaixo do seu.
export const ROLE_RANK = { owner: 4, admin: 3, manager: 2, staff: 1 };
