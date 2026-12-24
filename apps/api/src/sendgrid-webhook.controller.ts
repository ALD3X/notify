import {
  Controller,
  Headers,
  HttpCode,
  NotFoundException,
  Post,
  type RawBodyRequest,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { TrackingService } from './tracking.service.js';

/** Appelé par SendGrid. Fermé tant que SENDGRID_WEBHOOK_KEY n'est pas définie. */
@Controller('webhooks/sendgrid')
export class SendGridWebhookController {
  constructor(private readonly tracking: TrackingService) {}

  @Post()
  @HttpCode(204)
  async receive(
    @Req() req: RawBodyRequest<{ body: unknown }>,
    @Headers('x-twilio-email-event-webhook-timestamp') timestamp = '',
    @Headers('x-twilio-email-event-webhook-signature') signature = '',
  ) {
    if (!this.tracking.enabled) throw new NotFoundException();
    if (!req.rawBody || !this.tracking.isSigned(req.rawBody, timestamp, signature)) {
      throw new UnauthorizedException();
    }
    await this.tracking.record(Array.isArray(req.body) ? req.body : []);
  }
}
