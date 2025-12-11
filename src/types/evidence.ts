// src/types/evidence.ts
export type EvidenceItem = {
  vendor: string; url: string; title: string;
  currency: "USD"|"CAD"; price: number; shipping: number; total: number;
  condition?: "OE"|"Aftermarket"|"Used"|"Materials";
  oemPN?: string; fitmentScore: number;
};

export type IssueEvidence = {
  issueId: string;
  hypothesis: string;
  parts: Array<{
    cluster: "OE"|"Aftermarket"|"Used"|"Materials";
    p10: number; p50: number; p90: number; count: number;
    confidence: "low"|"med"|"high";
    items: EvidenceItem[];
  }>;
  labor: {
    p10: number; p50: number; p90: number; unit: "hours";
    cityRate: number; sources: Array<{vendor:string; url:string; hours:number}>;
  };
  notes?: string[];
};

export type EvidenceResponse =
  | { ok:true; currency:"USD"|"CAD"; issues: IssueEvidence[] }
  | { ok:false; error:string };
