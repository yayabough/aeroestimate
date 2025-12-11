"use client";
import React from "react";

export default function RiskMeter({ score }: { score: number }) {
  const s = Math.max(0, Math.min(1, Number(score) || 0));
  return (
 <div
   className="rm"
   role="meter"
   aria-valuemin={0}
   aria-valuemax={100}
   aria-valuenow={Math.round(s * 100)}
   aria-valuetext={`Severity ~${Math.round(s * 100)}%`} >      
   <div className="rm-track" />
      <div className="rm-thumb" style={{ left: `${s * 100}%` }} />
      <style jsx>{`
        .rm{ position:relative; width:100%; padding:10px 0; }
        .rm-track{
          width:100%;
          height:12px; border-radius:999px;
          background: linear-gradient(90deg,#2ecc71 0%,#f1c40f 50%,#e67e22 70%,#e74c3c 100%);
          opacity:.9;
        }
        .rm-thumb{
          position:absolute; top:50%; transform:translate(-50%,-50%);
          width:20px; height:20px; border-radius:50%;
          background:#fff; box-shadow:0 2px 8px rgba(0,0,0,.4);
          transition:left .45s ease;
        }
        @media (max-width:720px){
          .rm{ padding:12px 0; }
          .rm-track{ height:12px; }
          .rm-thumb{ width:22px; height:22px; }
        }
      `}</style>
    </div>
  );
}
