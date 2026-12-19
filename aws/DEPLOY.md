# Deploying Secret Santa, Sorted to AWS

This folder contains the infrastructure-as-code and Lambda entry points for deploying **Secret Santa, Sorted** on AWS:

- **Frontend**: AWS Amplify Hosting (`aws/amplify.yml`)
- **Auth**: Amazon Cognito User Pool with custom passwordless phone OTP (`aws/cognito-triggers/`)
- **API**: Amazon API Gateway HTTP API (v2) with Cognito JWT authorizer (`aws/template.yaml`)
- **Compute**: AWS Lambda (Node.js 22, ARM64) with least-privilege IAM
- **Database**: Amazon DynamoDB single-table store with encryption, PITR, and transactions (`aws/dynamodb-transactions.ts`)
- **Gift Ideas**: Amazon Bedrock (`AI_BACKEND=bedrock` in `server/ai/giftIdeas.ts`) — receives only wishlist taste hints and budget, never phone numbers, addresses, or usernames.

## Prerequisites

1. AWS CLI configured (`aws configure`) and AWS SAM CLI installed.
2. Amazon Bedrock model access enabled in your target region for `anthropic.claude-3-5-haiku-20241022-v1:0` (or set `BedrockModelId`).
3. Amazon SNS SMS sandbox exited (or test phone numbers verified) in your target region.

## Step 1 — Deploy backend with SAM

```bash
cd aws && npm install && cd ..
sam build -t aws/template.yaml
sam deploy --guided -t aws/template.yaml \
  --stack-name secret-santa-sorted \
  --capabilities CAPABILITY_IAM \
  --parameter-overrides \
    FrontendOrigin="https://main.YOUR_APP_ID.amplifyapp.com" \
    DemoPhone="+447700900101" \
    DemoOtp="REPLACE_WITH_6_DIGIT_SECRET"
```

Record the stack outputs: `ApiUrl`, `UserPoolId`, `UserPoolClientId`, and `TableName`.

## Step 2 — Host frontend on Amplify

1. Connect your repository in the AWS Amplify console and point it at `aws/amplify.yml`.
2. Add an SPA rewrite rule in **Rewrites and redirects**:
   - Source: `</^[^.]+$|\.(?!(css|gif|ico|jpg|jpeg|js|png|txt|svg|woff|woff2|ttf|map|json)$)([^.]+$)/>`
   - Target: `/index.html`
   - Type: `200 (Rewrite)`
3. Add a reverse-proxy rewrite rule forwarding `/api/<*>` to `<ApiUrl>/api/<*>` (Type `200 (Rewrite)`) so the browser calls your API on the same origin, or configure `FrontendOrigin` to match your Amplify URL.
