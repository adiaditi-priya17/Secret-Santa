import crypto from 'node:crypto';

function sha256(val: string): Buffer {
  return crypto.createHash('sha256').update(val).digest();
}

function safeEqual(a: string, b: string): boolean {
  return crypto.timingSafeEqual(sha256(a), sha256(b));
}

function normalize(raw: string): string {
  return `+${raw.replace(/\D/g, '')}`;
}

interface VerifyAuthEvent {
  request: {
    userAttributes: { phone_number?: string };
    privateChallengeParameters: { codeHash?: string; expiresAt?: string };
    challengeAnswer?: string;
  };
  response: { answerCorrect: boolean };
}

export const handler = async (event: VerifyAuthEvent) => {
  const answer = (event.request.challengeAnswer ?? '').trim();
  const { codeHash, expiresAt } = event.request.privateChallengeParameters ?? {};

  if (!answer || !codeHash || !expiresAt || Date.now() > Number(expiresAt)) {
    event.response.answerCorrect = false;
    return event;
  }

  if (codeHash === 'DEMO') {
    const demoPhone = process.env.DEMO_PHONE?.trim() ?? '';
    const demoOtp = process.env.DEMO_OTP?.trim() ?? '';
    const userPhone = event.request.userAttributes.phone_number ?? '';
    event.response.answerCorrect = Boolean(
      demoPhone &&
        demoOtp &&
        safeEqual(normalize(userPhone), normalize(demoPhone)) &&
        safeEqual(answer, demoOtp),
    );
    return event;
  }

  const candidateHash = crypto.createHash('sha256').update(answer).digest('hex');
  event.response.answerCorrect = safeEqual(candidateHash, codeHash);
  return event;
};
