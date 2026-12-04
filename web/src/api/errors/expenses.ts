export const messages: Record<string, string> = {
  'split must add up to the total':
    'A soma das parcelas precisa fechar exatamente o valor total da despesa.',
  'only the payer can confirm payment':
    'Só quem pagou a despesa pode confirmar ou contestar esse pagamento.',
  'split is not marked as paid':
    'Essa parcela ainda não foi marcada como paga.',
  'only the creator can modify this expense':
    'Só quem lançou esta despesa pode editá-la ou excluí-la.',
  'expense already has payments':
    'Esta despesa já tem pagamentos registrados e não pode ser alterada ou excluída.',
  'payer must be a current house member':
    'Escolha um morador atual da casa como quem pagou a despesa.',
  'payer must be part of this expense split':
    'Quem pagou a despesa precisa aparecer na divisão.',
  'recurringDay must be between 1 and 31':
    'Informe um dia do mês entre 1 e 31 para a recorrência.',
  'recurringDay is required when recurrence is active':
    'Escolha o dia do mês para ativar a repetição mensal.',
  'Expense total amount must be greater than zero':
    'O valor total da despesa precisa ser maior que zero.',
  'split has nothing to pay':
    'Sua parcela nesta despesa é R$ 0,00 e não precisa ser paga.',
  'cannot change recurrence of a generated occurrence':
    'Altere a recorrência na despesa original, não nesta ocorrência gerada.',
  "the payer's own share cannot be reopened":
    'A parcela de quem pagou a despesa não pode ser reaberta.',
  'Split values cannot be negative':
    'Os valores da divisão não podem ser negativos.',
  'active is required':
    'Informe se a recorrência deve ficar ativa ou pausada.',
  'only the creator or a house admin can change the recurrence':
    'Só quem lançou a despesa ou um administrador da casa pode alterar a recorrência.',
  'No custom split pending approval':
    'Não há nenhuma proposta de divisão aguardando votação nesta despesa.',
  'Vote cannot be null':
    'Escolha aprovar ou rejeitar a proposta antes de enviar seu voto.',
  'Attachment not found':
    'O comprovante não foi encontrado. Ele pode ter sido removido junto com a despesa.',
  'Could not read attachment':
    'Não foi possível ler o comprovante agora. Tente novamente em instantes.',
  'Failed to save expense attachment':
    'Não foi possível salvar o comprovante agora. Tente novamente em instantes.',
};
