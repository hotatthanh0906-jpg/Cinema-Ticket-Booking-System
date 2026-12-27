import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createAdminCombo,
  createAdminPriceRule,
  deactivateAdminCombo,
  deleteAdminCombo,
  deleteAdminPriceRule,
  listAdminCombos,
  listAdminPriceRules,
  listAllAdminCinemas,
  updateAdminCombo,
  updateAdminPriceRule,
} from './pricing-admin-api.js';

export const adminPricingKeys = {
  all: ['admin', 'catalog'],
  priceRuleLists: () => ['admin', 'catalog', 'price-rules', 'list'],
  priceRuleList: (query) => ['admin', 'catalog', 'price-rules', 'list', query],
  comboLists: () => ['admin', 'catalog', 'combos', 'list'],
  comboList: (query) => ['admin', 'catalog', 'combos', 'list', query],
  cinemaLookup: () => ['admin', 'catalog', 'cinemas', 'lookup'],
};

function invalidateCatalogQueries(queryClient) {
  queryClient.invalidateQueries({ queryKey: ['admin', 'catalog'] });
  queryClient.invalidateQueries({ queryKey: ['catalog'] });
}

export function useAdminPriceRules(query) {
  return useQuery({
    queryKey: adminPricingKeys.priceRuleList(query),
    queryFn: ({ signal }) => listAdminPriceRules(query, { signal }),
    staleTime: 15_000,
  });
}

export function useAdminCinemaLookup() {
  return useQuery({
    queryKey: adminPricingKeys.cinemaLookup(),
    queryFn: ({ signal }) => listAllAdminCinemas({ signal }),
    staleTime: 60_000,
  });
}

export function useAdminCombos(query) {
  return useQuery({
    queryKey: adminPricingKeys.comboList(query),
    queryFn: ({ signal }) => listAdminCombos(query, { signal }),
    staleTime: 15_000,
  });
}

export function useCreatePriceRuleMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (values) => createAdminPriceRule(values),
    onSuccess: () => {
      invalidateCatalogQueries(queryClient);
    },
  });
}

export function useUpdatePriceRuleMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ ruleId, values }) => updateAdminPriceRule(ruleId, values),
    onSuccess: () => {
      invalidateCatalogQueries(queryClient);
    },
  });
}

export function useDeletePriceRuleMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (ruleId) => deleteAdminPriceRule(ruleId),
    onSuccess: () => {
      invalidateCatalogQueries(queryClient);
    },
  });
}

export function useCreateComboMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (values) => createAdminCombo(values),
    onSuccess: () => {
      invalidateCatalogQueries(queryClient);
    },
  });
}

export function useUpdateComboMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ comboId, values }) => updateAdminCombo(comboId, values),
    onSuccess: () => {
      invalidateCatalogQueries(queryClient);
    },
  });
}

export function useDeactivateComboMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (comboId) => deactivateAdminCombo(comboId),
    onSuccess: () => {
      invalidateCatalogQueries(queryClient);
    },
  });
}

export function useDeleteComboMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (comboId) => deleteAdminCombo(comboId),
    onSuccess: () => {
      invalidateCatalogQueries(queryClient);
    },
  });
}
