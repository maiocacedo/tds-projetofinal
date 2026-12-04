export const adminErrors: Record<string, string> = {
  'permissions is required': 'Informe a lista de permissões para salvar.',
  'Permission names must not be null or blank':
    'Há uma permissão inválida na seleção. Confira e tente novamente.',
  'An administrator cannot remove their own ROLE_ADMIN_USERS':
    'Você não pode remover a própria permissão de administração.',
};

export const messages: Record<string, string> = adminErrors;
