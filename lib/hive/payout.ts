// Helper to parse payout strings like "1.234 HBD"
function parsePayout(val: string | undefined): number {
  if (!val) return 0;
  return parseFloat(val.replace(" HBD", "").replace(",", ""));
}

export function getPayoutValue(post: any): string {
  const createdDate = new Date(post.created);
  const now = new Date();

  // Calculate the time difference in days
  const timeDifferenceInMs = now.getTime() - createdDate.getTime();
  const timeDifferenceInDays = timeDifferenceInMs / (1000 * 60 * 60 * 24);

  if (timeDifferenceInDays >= 7) {
    // Post is older than 7 days, sum total and curator payouts. Bridge posts
    // (bridge.get_post) have no total_payout_value, only author_payout_value.
    const total = parsePayout(post.total_payout_value ?? post.author_payout_value);
    const curator = parsePayout(post.curator_payout_value);
    return (total + curator).toFixed(3);
  } else if (timeDifferenceInDays < 7) {
    // Post is less than 7 days old, return the pending payout value
    return parsePayout(post.pending_payout_value).toFixed(3);
  } else {
    return "0.000";
  }
}
