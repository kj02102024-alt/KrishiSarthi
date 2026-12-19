import mongoose from 'mongoose';
import Notification from '../models/Notification.js';

/**
 * Persist an in-app notification without failing the caller's primary action.
 */
export async function createNotification({ user, type = 'general', title, message, link = '' }) {
  if (!user || !title || !message || mongoose.connection.readyState !== 1) return null;
  try {
    return await Notification.create({
      user,
      type,
      title: String(title).slice(0, 160),
      message: String(message).slice(0, 1000),
      link: String(link || '').slice(0, 200),
    });
  } catch (error) {
    console.warn('Notification creation skipped:', error.message);
    return null;
  }
}
