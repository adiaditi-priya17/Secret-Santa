"""
Delivery-related Pydantic schemas.
"""

from typing import Optional

from pydantic import BaseModel, ConfigDict, Field


class DeliveryAddressCreate(BaseModel):
    """Request schema for setting the authenticated user's own delivery address."""

    event_id: str = Field(..., min_length=1)
    recipient_name: str = Field(..., min_length=1, max_length=200)
    address: str = Field(..., min_length=3, max_length=1000)
    city: str = Field(..., min_length=1, max_length=200)
    state: Optional[str] = Field(None, max_length=200)
    pin_code: Optional[str] = Field(None, max_length=20)
    phone_number: Optional[str] = Field(None, max_length=20)
    delivery_instructions: Optional[str] = Field(None, max_length=500)


class DeliveryAddressResponse(BaseModel):
    """Response schema for delivery address."""

    model_config = ConfigDict(from_attributes=True)

    address_id: str
    event_id: str
    recipient_id: str
    recipient_name: Optional[str] = None
    address: str
    city: Optional[str] = None
    state: Optional[str] = None
    pin_code: Optional[str] = None
    phone_number: Optional[str] = None
    delivery_instructions: Optional[str] = None
    created_at: str
    updated_at: Optional[str] = None


class DeliveryStatusUpdate(BaseModel):
    """Request schema for updating delivery status."""

    dispatch_status: str = Field(..., min_length=1)
    tracking_reference: Optional[str] = Field(None, max_length=100)
    gift_description: Optional[str] = Field(None, max_length=500)


class GiftDispatchResponse(BaseModel):
    """Response schema for tracking a gift."""

    gift_id: str
    event_id: str
    santa_user_id: str
    recipient_name: Optional[str] = None
    gift_description: str
    dispatch_status: str
    dispatch_date: Optional[str] = None
    delivery_deadline: Optional[str] = None
    tracking_reference: Optional[str] = None
    delivered_at: Optional[str] = None
