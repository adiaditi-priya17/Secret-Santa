import crypto from 'node:crypto';
import { SNSClient, PublishCommand } from '@aws-sdk/client-sns';

const sns = new SNSClient({});

function normalize(raw: string): string {
  return `+${raw.replace(/\D/g, '')}`;
}

interface CreateAuthEvent {
  request: {
    userAttributes: { phone_number?: string };
    session: unknown[];
  };
  response: {
    publicChallengeParameters: Record<string, string>;
    privateChallengeParameters: Record<string, string>;
    challengeMetadata: string;
  };
}

export const handler = async (event: CreateAuthEvent) => {
  const phone = event.request.userAttributes.phone_number ?? '';
  const demoPhone = process.env.DEMO_PHONE?.trim() ? normalize(process.env.DEMO_PHONE) : '';
  const isDemo = Boolean(demoPhone && normalize(phone) === demoPhone);

  let code = '';
  if (!isDemo) {
    code = String(crypto.randomInt(100000, 1000000));
    await sns.send(
      new PublishCommand({
        PhoneNumber: phone,
        Message: `Your Secret Santa, Sorted sign-in code is ${code}. It expires in 5 minutes.`,
        MessageAttributes: {
          'AWS.SNS.SMS.SMSType': { DataType: 'String', StringValue: 'Transactional' },
        },
      }),
    );
  }

  event.response.publicChallengeParameters = { channel: 'sms' };
  event.response.privateChallengeParameters = {
    // Store SHA-256 hash, never plaintext OTP. For demo, VerifyAuth checks env DEMO_OTP directly.
    codeHash: isDemo ? 'DEMO' : crypto.createHash('sha256').update(code).digest('hex'),
    expiresAt: String(Date.now() + 5 * 60 * 1000),
  };
  event.response.challengeMetadata = 'PHONE_OTP';
  return event;
};
