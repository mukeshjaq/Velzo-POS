export type PlanCode = 'basic' | 'mid' | 'top_end';

export function getPlanEntitlements(planCode: PlanCode, dailyLimit: number | null) {
  if (planCode === 'top_end') {
    return {
      label: 'Top-End (White-Label)',
      dailyLimit: dailyLimit ?? null,
      billHeaderMode: 'BRAND_ONLY' as const,
      allowCustomLogo: true,
      allowCustomTheme: true,
      allowBillBg: true,
      allowGstBlock: true,
      showSponsorAds: false,
    };
  }
  if (planCode === 'mid') {
    return {
      label: 'Mid (Co-Branded)',
      dailyLimit: dailyLimit ?? 300,
      billHeaderMode: 'VELZO_AND_SHOP' as const,
      allowCustomLogo: false,
      allowCustomTheme: false,
      allowBillBg: false,
      allowGstBlock: false,
      showSponsorAds: true,
    };
  }
  return {
    label: 'Basic (Trial / Starter)',
    dailyLimit: dailyLimit ?? 200,
    billHeaderMode: 'VELZO_ONLY' as const,
    allowCustomLogo: false,
    allowCustomTheme: false,
    allowBillBg: false,
    allowGstBlock: false,
    showSponsorAds: true,
  };
}
