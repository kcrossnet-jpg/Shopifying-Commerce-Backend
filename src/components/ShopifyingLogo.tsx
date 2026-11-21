import React from 'react';

interface ShopifyingLogoProps {
  className?: string;
}

export const ShopifyingLogo: React.FC<ShopifyingLogoProps> = ({
  className = 'w-8 h-8',
}) => {
  return (
    <svg
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Bag handle */}
      <path
        d="M12.5 11.5V9.5C12.5 6.46243 14.9624 4 18 4C21.0376 4 23.5 6.46243 23.5 9.5V11.5"
        stroke="#B91C1C"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      {/* Red commerce bag body */}
      <path
        d="M6.5 11.5C6.5 10.3954 7.39543 9.5 8.5 9.5H27.5C28.6046 9.5 29.5 10.3954 29.5 11.5L31 28.5C31.14 30.08 29.89 31.5 28.3 31.5H7.7C6.11 31.5 4.86 30.08 5 28.5L6.5 11.5Z"
        fill="#DC2626"
      />
      {/* Subtle faceted fold highlight */}
      <path
        d="M23.5 9.5H27.5C28.6046 9.5 29.5 10.3954 29.5 11.5L31 28.5C31.14 30.08 29.89 31.5 28.3 31.5H23.5V9.5Z"
        fill="#B91C1C"
      />
      {/* Crisp geometric S monogram */}
      <path
        d="M21.2 16.4C20.5 15.65 19.35 15.25 18.05 15.25C16.1 15.25 14.85 16.22 14.85 17.6C14.85 19.12 16.28 19.72 18.18 20.14C20.22 20.58 21.55 21.25 21.55 23.02C21.55 24.75 20.02 25.95 17.8 25.95C16.25 25.95 14.95 25.42 14.05 24.45"
        stroke="#FFFFFF"
        strokeWidth="2.35"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};
