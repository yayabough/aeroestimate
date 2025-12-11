"use client";

import React from "react";

type Props = {
  w?: number | string;
  h?: number | string;
  rounded?: number;
  className?: string;
};

export default function Skeleton({ w = "100%", h = 16, rounded = 8, className = "" }: Props) {
  return (
    <>
    <span aria-hidden="true" className={`ae-skel ${className}`} style={{ width: w, height: h, borderRadius: rounded }} />
      <style jsx>{`
        .ae-skel {
          display: inline-block;
          background: linear-gradient(90deg, #0e1621, #111b28, #0e1621);
          background-size: 200% 100%;
          animation: ae-skel-shimmer 1.1s linear infinite;
        }
        @keyframes ae-skel-shimmer {
          0% { background-position: 200% 0; }
          100% { background-position: -200% 0; }
        }
      `}</style>
    </>
  );
}
